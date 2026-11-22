import Foundation
import WatchConnectivity

// The outbox is accessed only on its serial queue.
final class WatchDelivery: NSObject, WCSessionDelegate, @unchecked Sendable {
  static let shared = WatchDelivery()

  private let spool = WatchCaptureSpool.deviceSpool("WatchOutbox")
  private let queue = DispatchQueue(label: "com.chinotto.watch.outbox")

  func activate() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    session.delegate = self
    if session.activationState == .notActivated {
      session.activate()
    }
    flush()
  }

  func keep(_ capture: WatchCapture, audio: URL) async throws {
    try await withCheckedThrowingContinuation { (completion: CheckedContinuation<Void, Error>) in
      queue.async {
        do {
          try self.spool.enqueue(capture, audio: audio)
          completion.resume()
        } catch {
          completion.resume(throwing: error)
        }
      }
    }
    flush()
  }

  func flush() {
    guard WCSession.isSupported() else { return }
    queue.async {
      let session = WCSession.default
      guard session.activationState == .activated, session.isCompanionAppInstalled else { return }

      let queued = Set(session.outstandingFileTransfers.compactMap { $0.file.metadata?["id"] as? String })
      for item in (try? self.spool.items()) ?? [] where !queued.contains(item.capture.key) {
        session.transferFile(item.audio, metadata: item.capture.metadata)
      }
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    if activationState == .activated { flush() }
  }

  func sessionCompanionAppInstalledDidChange(_ session: WCSession) {
    flush()
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
    guard userInfo["receiptVersion"] as? Int == WatchCapture.version,
          let key = userInfo["receivedId"] as? String,
          let id = UUID(uuidString: key) else { return }
    queue.async { try? self.spool.remove(id) }
  }
}
