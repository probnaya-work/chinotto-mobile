import Foundation
import WatchConnectivity

// The outbox is accessed only on its serial queue.
final class WatchDelivery: NSObject, WCSessionDelegate, @unchecked Sendable {
  static let shared = WatchDelivery()

  private let spool = WatchCaptureSpool.deviceSpool("WatchOutbox")
  private let queue = DispatchQueue(label: "com.chinotto.watch.outbox")
  private var retries = WatchTransferRetry()
  private var wakeup: DispatchWorkItem?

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
    queue.async { self.flushOnQueue() }
  }

  private func flushOnQueue() {
    wakeup?.cancel()
    wakeup = nil
    let session = WCSession.default
    guard session.activationState == .activated, session.isCompanionAppInstalled else { return }

    // A read failure must not erase retry state or make a saved thought disappear.
    guard let items = try? spool.items() else { return }
    retries.retain(Set(items.map { $0.capture.key }))
    let now = Date.now
    let queued = Set(session.outstandingFileTransfers.compactMap { $0.file.metadata?["id"] as? String })
    for item in items where !queued.contains(item.capture.key) && retries.isDue(item.capture.key, at: now) {
      session.transferFile(item.audio, metadata: item.capture.metadata)
    }
    if let next = retries.nextWakeup(at: now) {
      let work = DispatchWorkItem { [weak self] in self?.flushOnQueue() }
      wakeup = work
      queue.asyncAfter(deadline: .now() + next.timeIntervalSince(now), execute: work)
    }
  }

  func session(_ session: WCSession, didFinish fileTransfer: WCSessionFileTransfer, error: Error?) {
    guard let capture = WatchCapture(metadata: fileTransfer.file.metadata) else { return }
    queue.async {
      // Transport success is not a receipt: the phone may have failed to retain the file.
      // Keep the original and retry either outcome until the phone acknowledges it.
      self.retries.finished(capture.key, at: .now)
      self.flushOnQueue()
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
    queue.async {
      try? self.spool.remove(id)
      self.flushOnQueue()
    }
  }
}
