import StoreKit
import StoreKitTest
import XCTest

// A standalone test host keeps Xcode transactions separate from device and App Store accounts.
@MainActor
final class SubscriptionTests: XCTestCase {
    func testMonthly() async throws {
        try await exercise("chinotto.pro.monthly", price: Decimal(string: "3.99")!)
    }

    func testYearly() async throws {
        try await exercise("chinotto.pro.yearly", price: Decimal(string: "29.99")!)
    }

    private func exercise(_ sku: String, price: Decimal) async throws {
        let session = try SKTestSession(configurationFileNamed: "Chinotto")
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
        defer { session.clearTransactions() }
        let items = try await Product.products(for: [sku])
        let item = try XCTUnwrap(items.first)
        XCTAssertEqual(item.type, .autoRenewable)
        XCTAssertEqual(item.price, price)
        let purchase = try await session.buyProduct(identifier: item.id)
        XCTAssertEqual(purchase.environment, .xcode)
        XCTAssertEqual(purchase.productID, sku)
        await purchase.finish()
        try await AppStore.sync()
        var restored: [UInt64] = []
        for await entry in Transaction.currentEntitlements {
            if case .verified(let transaction) = entry, transaction.productID == sku {
                restored.append(transaction.originalID)
            }
        }
        XCTAssertEqual(restored, [purchase.originalID])
        XCTAssertEqual(session.allTransactions().count, 1)
    }
}
