import Foundation

/// In-memory pacing only. The spool remains the source of truth after a restart.
struct WatchTransferRetry {
  private struct Attempt {
    let delay: TimeInterval
    let after: Date
  }

  private var attempts: [String: Attempt] = [:]

  func isDue(_ key: String, at now: Date) -> Bool {
    guard let attempt = attempts[key] else { return true }
    return attempt.after <= now
  }

  mutating func finished(_ key: String, at now: Date) {
    let delay = min((attempts[key]?.delay ?? 30) * 2, 15 * 60)
    attempts[key] = Attempt(delay: delay, after: now.addingTimeInterval(delay))
  }

  mutating func retain(_ keys: Set<String>) {
    attempts = attempts.filter { keys.contains($0.key) }
  }

  func nextWakeup(at now: Date) -> Date? {
    // An overdue item is either being transferred or was just queued by flush.
    // Its completion callback will supply the next deadline.
    attempts.values.map(\.after).filter { $0 > now }.min()
  }
}
