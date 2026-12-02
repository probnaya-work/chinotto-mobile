import Foundation
import React

@objc(ChinottoShareInbox)
final class ChinottoShareInbox: NSObject {
  private let queue = DispatchQueue(label: "chinotto.share-inbox")

  @objc(pending:rejecter:)
  func pending(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      do { resolve(try ShareInbox.pending()) }
      catch { reject("E_SHARE_INBOX", "Could not read the share inbox.", error) }
    }
  }

  @objc(complete:resolver:rejecter:)
  func complete(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      do {
        try ShareInbox.complete(id: id)
        resolve(nil)
      } catch {
        reject("E_SHARE_INBOX", "Could not acknowledge the shared item.", error)
      }
    }
  }
}
