import Foundation

struct WatchCapture: Codable {
  static let version = 1
  static let maximumDurationMs = 300_000

  let id: UUID
  let capturedAtMs: Int64
  let durationMs: Int

  var key: String { id.uuidString.lowercased() }

  var isValid: Bool {
    capturedAtMs > 0 && capturedAtMs <= 8_640_000_000_000_000
      && (1...Self.maximumDurationMs).contains(durationMs)
  }

  var metadata: [String: Any] {
    ["version": Self.version, "id": key, "capturedAtMs": capturedAtMs, "durationMs": durationMs]
  }

  init(id: UUID, capturedAtMs: Int64, durationMs: Int) {
    self.id = id
    self.capturedAtMs = capturedAtMs
    self.durationMs = durationMs
  }

  init?(metadata: [String: Any]?) {
    guard let metadata, metadata["version"] as? Int == Self.version,
          let key = metadata["id"] as? String, let id = UUID(uuidString: key),
          let capturedAtMs = metadata["capturedAtMs"] as? Int64,
          let durationMs = metadata["durationMs"] as? Int else { return nil }
    self.init(id: id, capturedAtMs: capturedAtMs, durationMs: durationMs)
    guard isValid else { return nil }
  }
}

/// One visible directory per capture. Publish it only after both files are on disk.
/// Each process serializes its own access to this spool.
struct WatchCaptureSpool {
  struct Item {
    let capture: WatchCapture
    let audio: URL
  }

  let root: URL
  private let files = FileManager.default

  static func deviceSpool(_ name: String) -> Self {
    let support = URL.applicationSupportDirectory
    return Self(root: support.appendingPathComponent(name, isDirectory: true))
  }

  func enqueue(_ capture: WatchCapture, audio source: URL) throws {
    guard capture.isValid else { throw CocoaError(.fileWriteInvalidFileName) }
    let destination = directory(capture.key)
    if files.fileExists(atPath: destination.path) { return }

    let info = try source.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
    guard info.isRegularFile == true, let bytes = info.fileSize, bytes > 0, bytes <= 8_000_000 else {
      throw CocoaError(.fileReadCorruptFile)
    }

    let staging = root.appendingPathComponent(".\(UUID().uuidString)", isDirectory: true)
    try files.createDirectory(at: staging, withIntermediateDirectories: true)
    defer { try? files.removeItem(at: staging) }
    try files.copyItem(at: source, to: staging.appendingPathComponent("capture.m4a"))
    try JSONEncoder().encode(capture).write(to: staging.appendingPathComponent("capture.json"))
    try files.moveItem(at: staging, to: destination)
  }

  func items() throws -> [Item] {
    guard files.fileExists(atPath: root.path) else { return [] }
    let directories = try files.contentsOfDirectory(at: root, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
    return directories.compactMap { directory in
      let key = directory.lastPathComponent
      guard let data = try? Data(contentsOf: directory.appendingPathComponent("capture.json")),
            let capture = try? JSONDecoder().decode(WatchCapture.self, from: data),
            capture.isValid, capture.key == key else { return nil }
      let audio = directory.appendingPathComponent("capture.m4a")
      guard files.fileExists(atPath: audio.path) else { return nil }
      return Item(capture: capture, audio: audio)
    }.sorted { $0.capture.capturedAtMs < $1.capture.capturedAtMs }
  }

  func remove(_ id: UUID) throws {
    let path = directory(id.uuidString.lowercased())
    if files.fileExists(atPath: path.path) { try files.removeItem(at: path) }
  }

  private func directory(_ key: String) -> URL {
    root.appendingPathComponent(key, isDirectory: true)
  }
}
