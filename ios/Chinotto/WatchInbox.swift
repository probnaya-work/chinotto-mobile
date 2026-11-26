import Foundation
import WatchConnectivity

extension Notification.Name {
  static let watchCaptureArrived = Notification.Name("ChinottoWatchCaptureArrived")
}

final class WatchInbox: NSObject, WCSessionDelegate {
  static let shared = WatchInbox()

  private let spool = WatchCaptureSpool.deviceSpool("WatchInbox")
  private let receipts = URL.applicationSupportDirectory.appendingPathComponent("WatchCaptureReceipts", isDirectory: true)
  private let queue = DispatchQueue(label: "com.chinotto.watch.inbox")

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    session.delegate = self
    session.activate()
  }

  func pending() throws -> [[String: Any]] {
    try queue.sync {
      try spool.items().filter { !hasReceipt($0.capture.id) }.map { item in
        [
          "id": item.capture.key,
          "capturedAtMs": item.capture.capturedAtMs,
          "durationMs": item.capture.durationMs,
          "audioUri": item.audio.absoluteString,
        ]
      }
    }
  }

  func complete(_ key: String) throws {
    guard let id = UUID(uuidString: key) else { throw CocoaError(.fileWriteInvalidFileName) }
    try queue.sync {
      try FileManager.default.createDirectory(at: receipts, withIntermediateDirectories: true)
      try Data().write(to: receipt(id), options: .atomic)
      // Recording and receipt are already durable. Cleanup can be retried on redelivery.
      try? spool.remove(id)
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {}

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func session(_ session: WCSession, didReceive file: WCSessionFile) {
    guard let capture = WatchCapture(metadata: file.metadata) else { return }
    do {
      try queue.sync {
        if hasReceipt(capture.id) {
          try? spool.remove(capture.id)
        } else {
          // The system removes its temporary copy once this delegate returns.
          try spool.enqueue(capture, audio: file.fileURL)
        }
      }
      if session.activationState == .activated {
        session.transferUserInfo(["receiptVersion": WatchCapture.version, "receivedId": capture.key])
      }
      NotificationCenter.default.post(name: .watchCaptureArrived, object: nil)
    } catch {
      // The Watch retains its original until it receives a receipt.
    }
  }

  private func receipt(_ id: UUID) -> URL {
    receipts.appendingPathComponent(id.uuidString.lowercased())
  }

  private func hasReceipt(_ id: UUID) -> Bool {
    FileManager.default.fileExists(atPath: receipt(id).path)
  }
}
