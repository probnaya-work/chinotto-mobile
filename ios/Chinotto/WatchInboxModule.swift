import Foundation
import React

@objc(WatchInboxModule)
final class WatchInboxModule: RCTEventEmitter {
  override func supportedEvents() -> [String]! { ["watchCaptureArrived"] }

  override func startObserving() {
    NotificationCenter.default.addObserver(self, selector: #selector(arrived), name: .watchCaptureArrived, object: nil)
  }

  override func stopObserving() {
    NotificationCenter.default.removeObserver(self, name: .watchCaptureArrived, object: nil)
  }

  @objc private func arrived() {
    DispatchQueue.main.async { [weak self] in
      self?.sendEvent(withName: "watchCaptureArrived", body: nil)
    }
  }

  @objc(pending:rejecter:)
  func pending(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do { resolve(try WatchInbox.shared.pending()) }
    catch { reject("watch_inbox_read", "Could not read saved Watch recordings.", error) }
  }

  @objc(complete:resolver:rejecter:)
  func complete(_ id: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      try WatchInbox.shared.complete(id)
      resolve(nil)
    } catch {
      reject("watch_inbox_complete", "Could not finish importing a Watch recording.", error)
    }
  }
}
