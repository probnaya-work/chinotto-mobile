import Foundation
import XCTest
@testable import WatchCaptureCore

final class WatchCaptureSpoolTests: XCTestCase {
  private var directory: URL!
  private var spool: WatchCaptureSpool!

  override func setUpWithError() throws {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    spool = WatchCaptureSpool(root: directory.appendingPathComponent("outbox"))
  }

  override func tearDownWithError() throws {
    try FileManager.default.removeItem(at: directory)
  }

  private func capture(at time: Int64 = 1_800_000_000_000) -> WatchCapture {
    WatchCapture(id: UUID(), capturedAtMs: time, durationMs: 7_000)
  }

  private func audio(_ bytes: [UInt8] = [1, 2, 3]) throws -> URL {
    let url = directory.appendingPathComponent(UUID().uuidString + ".m4a")
    try Data(bytes).write(to: url)
    return url
  }

  func testKeepsIndependentCopyAndMetadataAcrossRestart() throws {
    let thought = capture()
    let source = try audio()
    try spool.enqueue(thought, audio: source)
    try FileManager.default.removeItem(at: source)
    let restarted = WatchCaptureSpool(root: spool.root)
    let item = try XCTUnwrap(restarted.items().first)
    XCTAssertEqual(item.capture.key, thought.key)
    XCTAssertEqual(item.capture.capturedAtMs, thought.capturedAtMs)
    XCTAssertEqual(item.capture.durationMs, thought.durationMs)
    XCTAssertEqual(try Data(contentsOf: item.audio), Data([1, 2, 3]))
  }

  func testRedeliveryDoesNotOverwriteTheRetainedOriginal() throws {
    let thought = capture()
    try spool.enqueue(thought, audio: audio())
    try spool.enqueue(thought, audio: audio([4, 5, 6]))
    XCTAssertEqual(try spool.items().count, 1)
    XCTAssertEqual(try Data(contentsOf: XCTUnwrap(spool.items().first).audio), Data([1, 2, 3]))
  }

  func testRejectsEmptyAudioAndInvalidMetadataWithoutPublishingAnItem() throws {
    XCTAssertThrowsError(try spool.enqueue(capture(), audio: audio([])))
    let invalid = WatchCapture(id: UUID(), capturedAtMs: 0, durationMs: 7_000)
    XCTAssertThrowsError(try spool.enqueue(invalid, audio: audio()))
    XCTAssertTrue(try spool.items().isEmpty)
  }

  func testHiddenPartialWriteIsNotDeliveredAndVisibleItemsStayChronological() throws {
    let hidden = spool.root.appendingPathComponent(".interrupted")
    try FileManager.default.createDirectory(at: hidden, withIntermediateDirectories: true)
    let later = capture(at: 1_800_000_001_000)
    let earlier = capture()
    try spool.enqueue(later, audio: audio())
    try spool.enqueue(earlier, audio: audio())
    XCTAssertEqual(try spool.items().map { $0.capture.key }, [earlier.key, later.key])
  }

  func testReceiptCleanupIsIdempotentAndKeepsOtherThoughts() throws {
    let received = capture()
    let pending = capture()
    try spool.enqueue(received, audio: audio())
    try spool.enqueue(pending, audio: audio())
    try spool.remove(received.id)
    try spool.remove(received.id)
    XCTAssertEqual(try spool.items().map { $0.capture.key }, [pending.key])
  }
}
