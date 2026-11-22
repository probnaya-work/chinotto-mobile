import AVFoundation
import SwiftUI
import WatchKit

@MainActor
final class WatchRecorder: NSObject, ObservableObject, AVAudioRecorderDelegate {
  enum Phase: Equatable {
    case ready, opening, listening, saving, saved, permissionDenied, unavailable, saveFailed
  }

  @Published private(set) var phase: Phase = .ready
  @Published private(set) var elapsed = 0
  @Published private(set) var levels = Array(repeating: 0.0, count: 17)

  private struct Draft {
    let id: UUID
    let url: URL
    let date: Date
  }

  private var recorder: AVAudioRecorder?
  private var draft: Draft?
  private var meter: Timer?

  func start() async {
    switch phase {
    case .ready, .saved, .unavailable, .permissionDenied: break
    default: return
    }
    phase = .opening
    guard await AVAudioApplication.requestRecordPermission() else {
      phase = .permissionDenied
      return
    }

    do {
      let audioSession = AVAudioSession.sharedInstance()
      try audioSession.setCategory(.record)
      try audioSession.setActive(true)

      let id = UUID()
      let directory = URL.temporaryDirectory
      let url = directory.appendingPathComponent(id.uuidString, isDirectory: false).appendingPathExtension("m4a")
      draft = Draft(id: id, url: url, date: .now)

      let recorder = try AVAudioRecorder(url: url, settings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 24_000,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 48_000,
      ])
      recorder.delegate = self
      recorder.isMeteringEnabled = true
      guard recorder.record(forDuration: Double(WatchCapture.maximumDurationMs) / 1_000) else {
        throw CocoaError(.fileWriteUnknown)
      }

      self.recorder = recorder
      elapsed = 0
      levels = Array(repeating: 0, count: levels.count)
      phase = .listening
      meter = Timer.scheduledTimer(withTimeInterval: 0.09, repeats: true) { [weak self] _ in
        Task { @MainActor in self?.sample() }
      }
    } catch {
      discardDraft()
      phase = .unavailable
    }
  }

  func clearConfirmation() {
    if phase == .saved { phase = .ready }
  }

  func keep() {
    guard phase == .listening || phase == .saveFailed, let draft else { return }
    phase = .saving
    stopMicrophone()
    Task { await save(draft) }
  }

  private func save(_ draft: Draft) async {
    do {
      let audio = try AVAudioFile(forReading: draft.url)
      let sampleRate = audio.fileFormat.sampleRate
      guard audio.length > 0, sampleRate > 0 else { throw CocoaError(.fileReadCorruptFile) }
      let duration = min(Double(WatchCapture.maximumDurationMs), Double(audio.length) / sampleRate * 1_000)
      let capture = WatchCapture(
        id: draft.id,
        capturedAtMs: Int64(draft.date.timeIntervalSince1970 * 1_000),
        durationMs: max(1, Int(duration))
      )
      try await WatchDelivery.shared.keep(capture, audio: draft.url)
      discardDraft()
      withAnimation(.easeOut(duration: 0.18)) { phase = .saved }
      WKInterfaceDevice.current().play(.success)
    } catch {
      phase = .saveFailed
    }
  }

  private func sample() {
    guard let recorder, recorder.isRecording else { return }
    recorder.updateMeters()
    elapsed = Int(recorder.currentTime)
    let power = Double(recorder.averagePower(forChannel: 0))
    levels = Array(levels.dropFirst()) + [min(1, max(0, (power + 55) / 55))]
  }

  private func stopMicrophone() {
    meter?.invalidate()
    meter = nil
    recorder?.delegate = nil
    recorder?.stop()
    recorder = nil
    try? AVAudioSession.sharedInstance().setActive(false)
  }

  private func discardDraft() {
    stopMicrophone()
    if let draft { try? FileManager.default.removeItem(at: draft.url) }
    draft = nil
  }

  nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
    Task { @MainActor in
      guard self.recorder === recorder, self.phase == .listening else { return }
      if flag {
        self.keep()
      } else {
        self.stopMicrophone()
        self.phase = .saveFailed
      }
    }
  }

  nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
    Task { @MainActor in
      guard self.recorder === recorder, self.phase == .listening else { return }
      self.stopMicrophone()
      self.phase = .saveFailed
    }
  }
}
