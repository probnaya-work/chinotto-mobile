import Foundation
import React
import StoreKit

/// Select the account namespace on this installation. Only RevenueCat on the
/// server can grant Pro. No receipt, account ID or transaction leaves this bridge.
@objc(ChinottoStoreEnvironment)
final class ChinottoStoreEnvironment: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(current:rejecter:)
  func current(_ resolve: @escaping RCTPromiseResolveBlock,
               reject: @escaping RCTPromiseRejectBlock) {
    Task {
      if let result = try? await AppTransaction.shared,
         case .verified(let transaction) = result,
         transaction.bundleID == Bundle.main.bundleIdentifier {
        switch transaction.environment {
        case .production: resolve("production")
        case .sandbox, .xcode: resolve("sandbox")
        default: reject("store_unknown", "Unrecognized App Store environment.", nil)
        }
        return
      }
      // A receipt can already be installed while StoreKit is offline. This
      // fallback selects a server only. It never authenticates a purchase.
      switch Bundle.main.appStoreReceiptURL?.lastPathComponent {
      case "sandboxReceipt": resolve("sandbox")
      case "receipt": resolve("production")
      default:
        #if targetEnvironment(simulator)
        resolve("sandbox")
        #else
        reject("store_unavailable", "App Store information is unavailable.", nil)
        #endif
      }
    }
  }
}
