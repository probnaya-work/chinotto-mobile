import Foundation

/// Shared by the extension and the app. Each confirmation gets its own atomic file.
struct ShareDelivery: Codable, Sendable {
  let id: String
  let capturedAtMs: Double
  let url: String?
  let title: String?
  let texts: [String]
  let note: String?
}

enum ShareInbox {
  private static func directory() throws -> URL {
    guard let container = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: "group.com.chinotto.mobile"
    ) else {
      throw CocoaError(.fileNoSuchFile)
    }
    return container.appendingPathComponent("share-inbox-v1", isDirectory: true)
  }

  static func save(_ delivery: ShareDelivery) throws {
    let folder = try directory()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let target = folder.appendingPathComponent(delivery.id).appendingPathExtension("json")
    try JSONEncoder().encode(delivery).write(
      to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
    )
  }

  static func pending() throws -> [[String: Any]] {
    let folder = try directory()
    let files: [URL]
    do {
      files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
    } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
      return []
    }
    return files.compactMap { file in
      guard file.pathExtension == "json",
            let uuid = UUID(uuidString: file.deletingPathExtension().lastPathComponent),
            let data = try? Data(contentsOf: file),
            let delivery = try? JSONDecoder().decode(ShareDelivery.self, from: data),
            delivery.id == uuid.uuidString.lowercased()
      else { return nil }
      return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
  }

  static func complete(id: String) throws {
    guard let uuid = UUID(uuidString: id) else { throw CocoaError(.fileReadInvalidFileName) }
    let file = try directory().appendingPathComponent(uuid.uuidString.lowercased()).appendingPathExtension("json")
    do {
      try FileManager.default.removeItem(at: file)
    } catch let error as CocoaError where error.code == .fileNoSuchFile || error.code == .fileReadNoSuchFile {
      // Idempotent acknowledgement.
    }
  }
}
