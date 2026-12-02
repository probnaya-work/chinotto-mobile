import Foundation
import XCTest
@testable import WatchCaptureCore

final class WatchTransferRetryTests: XCTestCase {
  private let now = Date(timeIntervalSince1970: 1_800_000_000)

  func testNewThoughtDoesNotWaitForAnotherThoughtsRetry() {
    var retries = WatchTransferRetry()
    retries.finished("earlier", at: now)
    XCTAssertFalse(retries.isDue("earlier", at: now))
    XCTAssertTrue(retries.isDue("new", at: now))
    XCTAssertEqual(retries.nextWakeup(at: now), now.addingTimeInterval(60))
  }

  func testFinishedTransferWaitsBeforeRedeliveryAndBecomesDueAtDeadline() {
    var retries = WatchTransferRetry()
    retries.finished("thought", at: now)
    XCTAssertFalse(retries.isDue("thought", at: now.addingTimeInterval(59)))
    XCTAssertTrue(retries.isDue("thought", at: now.addingTimeInterval(60)))
    // Avoid a hot timer loop while Watch Connectivity still owns a transfer.
    XCTAssertNil(retries.nextWakeup(at: now.addingTimeInterval(60)))
  }

  func testRepeatedMissingReceiptsBackOffWithoutStarvingOtherThoughts() {
    var retries = WatchTransferRetry()
    var time = now
    let delays: [TimeInterval] = [60, 120, 240, 480, 900, 900, 900]
    for delay in delays {
      retries.finished("thought", at: time)
      XCTAssertEqual(retries.nextWakeup(at: time), time.addingTimeInterval(delay))
      time = time.addingTimeInterval(delay)
    }
    retries.finished("another", at: time)
    XCTAssertEqual(retries.nextWakeup(at: time), time.addingTimeInterval(60))
  }

  func testReceiptRemovesOnlyTheAcknowledgedThoughtsRetry() {
    var retries = WatchTransferRetry()
    retries.finished("received", at: now)
    retries.finished("pending", at: now.addingTimeInterval(10))
    retries.retain(["pending"])
    XCTAssertEqual(retries.nextWakeup(at: now), now.addingTimeInterval(70))
    retries.retain([])
    XCTAssertNil(retries.nextWakeup(at: now))
  }
}
