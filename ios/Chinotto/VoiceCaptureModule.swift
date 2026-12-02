import AVFoundation
import Foundation
import React
import Speech
import UIKit

/// On-device voice capture: `AVAudioEngine` buffers written to disk, and fed to
/// `SFSpeechRecognizer` on the way past.
///
/// **The audio is the canonical material; the transcript is derived from it.** That ordering
/// is the whole design of this module and is not an implementation preference:
///
///   * the file is opened and written from the same tap that feeds the recogniser, so a
///     recording exists from the first buffer, before transcription can succeed or fail;
///   * every exit path — manual stop, silence, timeout or interruption — closes the file and
///     reports where it is; a recogniser error is not an exit and audio keeps recording;
///   * if the recogniser never starts, or dies halfway, the recording is unaffected and is
///     still reported. A transcription failure must never lose what somebody said.
///
/// **Recognition happens on this iPhone or not at all.** Apple's recogniser sends audio to
/// Apple's servers unless a request both *requires* on-device recognition and is made on a
/// recogniser that *supports* it — the flag alone is ignored where support is missing. So
/// every recognition task in this file is created by `onDeviceTask`, which refuses to create
/// one unless both are true, and a request only exists once its task does: without a local
/// recogniser no buffer is ever handed to Speech, and the recording simply has no words yet.
/// `__tests__/voiceOnDeviceOnly.test.ts` reads this file to keep it that way.
///
/// The microphone and speech recognition are separate permissions and are treated as such.
/// Without the microphone nothing can be recorded; without speech recognition — denied,
/// restricted, or unsupported for the language — the recording is made anyway.
///
/// Default `continuous` mode: listen until manual stop (max ~5 min).
@objc(VoiceCaptureModule)
final class VoiceCaptureModule: RCTEventEmitter {
  private static let stateEvent = "VoiceCaptureState"
  private static let levelEvent = "VoiceCaptureLevel"
  private static let partialEvent = "VoiceCapturePartial"
  private static let finalEvent = "VoiceCaptureFinal"
  private static let errorEvent = "VoiceCaptureError"

  /// Serializes taps, recognition callbacks, and timers.
  private let workQueue = DispatchQueue(label: "com.chinotto.mobile.voicecapture")

  private var engine: AVAudioEngine?

  /// The retained recording. Canonical material — see the type comment.
  private var audioFile: AVAudioFile?
  /// Path relative to the app's Documents directory. iOS rewrites the absolute container
  /// path on reinstall, so an absolute path recorded today can be wrong tomorrow.
  private var audioRelativePath: String?
  private var currentRecordingPath: String?
  private var recordedFrames: AVAudioFramePosition = 0
  private var captureGeneration: UInt64 = 0
  private var receivedInput = false
  private var recordedSampleRate: Double = 0
  private var audioWriteFailure: String?

  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var recognizer: SFSpeechRecognizer?
  /// What happened to recognition in this session, reported with the final event:
  /// `on_device` · `unavailable` · `denied` · `failed`. See `Recognition`.
  private var recognition = Recognition.unavailable

  /// A retained recording being read back as words (`transcribeFile`). One at a time.
  private var fileTask: SFSpeechRecognitionTask?
  private var cancelFileReadback: (() -> Void)?

  private var maxTimer: DispatchSourceTimer?
  private var didEmitFinal = false

  private var lastTranscript = ""
  private var committedTranscript = ""
  /// The words owned by the current recognition task. Kept separately so a pause can
  /// commit only this segment instead of duplicating everything already committed.
  private var currentSegmentTranscript = ""
  /// Makes callbacks from a task we just replaced harmless to the new task.
  // Advances across recordings as well as segments so cancelled tasks cannot match again.
  private var recognitionGeneration = 0
  private var heardSpeech = false
  /// Speech in the recognition segment that is currently receiving audio. This is separate
  /// from `heardSpeech`, which means the whole recording has heard something and protects
  /// only the initial no-speech timeout.
  private var currentSegmentHeardAudio = false
  private var silenceSeconds: Double = 0
  private var isListening = false
  private var isStarting = false
  private var isFinalizing = false
  private var lastLevelEmitAt: TimeInterval = 0
  private var continuousMode = true
  private var recognitionRestartCount = 0

  /// Continuous (GPT-style): manual stop; cap at 5 min. Burst: 10s max, ~1.25s silence after speech.
  private var maxDurationSeconds: TimeInterval = 300
  private var silenceStopSeconds: TimeInterval = 0
  private let burstMaxDurationSeconds: TimeInterval = 10
  private let burstSilenceStopSeconds: TimeInterval = 1.25
  private let idleNoSpeechSeconds: TimeInterval = 45
  private let firstInputTimeoutSeconds: TimeInterval = 3
  private let maxRecognitionRestarts = 180
  /// Apple Speech sometimes keeps a task open across a pause, then replaces its partial
  /// transcript with only the words spoken after that pause. Close just the recognition
  /// segment first; the microphone and retained recording remain continuous.
  private let continuousPhraseSilenceSeconds: TimeInterval = 1.6
  private let speechRmsThreshold: Float = 0.022
  private let silenceRmsThreshold: Float = 0.012

  override static func requiresMainQueueSetup() -> Bool { true }

  override func supportedEvents() -> [String]! {
    [Self.stateEvent, Self.levelEvent, Self.partialEvent, Self.finalEvent, Self.errorEvent]
  }

  override init() {
    super.init()
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleResignActive),
      name: UIApplication.willResignActiveNotification,
      object: nil
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleInterruption),
      name: AVAudioSession.interruptionNotification,
      object: nil
    )
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  @objc private func handleResignActive() {
    workQueue.async { [weak self] in
      self?.finalizeCapture(reason: "background", errorToEmit: nil)
    }
  }

  @objc private func handleInterruption(_ notification: Notification) {
    guard
      let value = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: value),
      type == .began
    else { return }
    workQueue.async { [weak self] in
      self?.finalizeCapture(reason: "interruption", errorToEmit: nil)
    }
  }

  // MARK: - React API

  @objc(start:resolver:rejecter:)
  func start(
    _ options: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    workQueue.async { [weak self] in
      guard let self else { return }
      if self.isListening || self.isStarting || self.isFinalizing {
        let message = "A voice capture is already active."
        DispatchQueue.main.async { reject("E_VOICE_BUSY", message, nil) }
        return
      }
      self.isStarting = true

      // Starting never raises a system sheet. The first tap prepares permissions and ends;
      // only a later, deliberate tap is allowed to open a recording.
      guard self.microphonePermissionIsGranted else {
        let message = "Microphone access is not authorized."
        self.isStarting = false
        DispatchQueue.main.async {
          reject("E_VOICE_PERMISSION", message, nil)
          self.emitError(code: "permission_denied", message: message)
        }
        return
      }

      // Only a deliberate, authorized recording takes priority over background readback.
      self.cancelFileReadback?()

      let localeIdentifier = options?["locale"] as? String
      let locale = localeIdentifier.map { Locale(identifier: $0) } ?? Locale.current
      self.resolveRecognizer(locale: locale, mayAsk: false) { speechRec, status in
        // The no-prompt check completes synchronously on this queue. A following Stop or
        // Discard must land after this session starts.
        self.startSession(options: options, recognizer: speechRec, recognition: status, resolve: resolve, reject: reject)
      }
    }
  }

  /// Reads the complete first-use state without raising either system sheet.
  @objc(permissionStatus:rejecter:)
  func permissionStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    switch microphonePermissionState {
    case "denied":
      resolve("denied")
    case "ask":
      resolve("ask")
    case "granted":
      resolve(SFSpeechRecognizer.authorizationStatus() == .notDetermined ? "ask" : "granted")
    default:
      resolve("denied")
    }
  }

  /// Requests first-use access without opening audio or creating a capture.
  @objc(requestPermissions:rejecter:)
  func requestPermissions(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    requestMicrophone { granted in
      guard granted else {
        DispatchQueue.main.async { resolve("denied") }
        return
      }

      let finish: () -> Void = { DispatchQueue.main.async { resolve("granted") } }
      if SFSpeechRecognizer.authorizationStatus() == .notDetermined {
        SFSpeechRecognizer.requestAuthorization { _ in finish() }
      } else {
        finish()
      }
    }
  }

  @objc func stop() {
    workQueue.async { [weak self] in
      self?.finalizeCapture(reason: "manual", errorToEmit: nil)
    }
  }

  @objc(discard:)
  func discard(_ relativePath: String) {
    workQueue.async { [weak self] in
      guard let self, self.currentRecordingPath == relativePath else { return }
      if self.isListening {
        self.finalizeCapture(reason: "discard", errorToEmit: nil)
        return
      }
      // An interruption may have closed this capture just before Discard reached the queue.
      // Remove only an outstanding receipt for the exact capture the person discarded.
      if let receipt = self.completionURL(forPath: relativePath),
         FileManager.default.fileExists(atPath: receipt.path) {
        do {
          try FileManager.default.removeItem(at: receipt)
          if let file = self.retainedAudioURL(relativePath) { try FileManager.default.removeItem(at: file) }
        } catch { /* The Record handler can retry cleanup. */ }
      }
    }
  }

  /// Reads a retained recording back as words, on this iPhone only.
  ///
  /// Resolves `{ status, text? }`, never rejects for a recognition outcome:
  /// `ok` · `no_speech` · `unavailable` · `denied` · `failed` · `busy` · `missing`.
  /// Never asks for a permission — a retry happens in the background, and a prompt is only
  /// ever raised by somebody tapping the circle.
  @objc(transcribeFile:resolver:rejecter:)
  func transcribeFile(
    _ relativePath: NSString,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    workQueue.async { [weak self] in
      guard let self else { return }
      let answer: (String, String?) -> Void = { status, text in
        var body: [String: Any] = ["status": status]
        if let text { body["text"] = text }
        DispatchQueue.main.async { resolve(body) }
      }

      // A live recording owns the recogniser and the audio session; a retry can wait.
      if self.isStarting || self.isListening || self.isFinalizing || self.fileTask != nil {
        answer("busy", nil)
        return
      }
      guard let url = self.retainedAudioURL(relativePath as String) else {
        answer("missing", nil)
        return
      }

      self.resolveRecognizer(locale: Locale.current, mayAsk: false) { speechRec, status in
        self.workQueue.async {
          guard let speechRec, status == .onDevice else {
            answer(status == .denied ? "denied" : "unavailable", nil)
            return
          }
          if self.isStarting || self.isListening || self.isFinalizing || self.fileTask != nil {
            answer("busy", nil)
            return
          }

          let fileRequest = SFSpeechURLRecognitionRequest(url: url)
          fileRequest.shouldReportPartialResults = false

          var settled = false
          let settle: (String, String?) -> Void = { status, text in
            // Called on `workQueue` only.
            guard !settled else { return }
            settled = true
            let finishedTask = self.fileTask
            self.fileTask = nil
            self.cancelFileReadback = nil
            finishedTask?.cancel()
            answer(status, text)
          }

          let task = Self.onDeviceTask(recognizer: speechRec, request: fileRequest) { result, error in
            self.workQueue.async {
              if let result, result.isFinal {
                let text = result.bestTranscription.formattedString
                  .trimmingCharacters(in: .whitespacesAndNewlines)
                settle(text.isEmpty ? "no_speech" : "ok", text.isEmpty ? nil : text)
                return
              }
              if let error {
                let ns = error as NSError
                // 1110: no speech detected in the audio. A real answer, not a failure.
                if ns.domain == "kAFAssistantErrorDomain", ns.code == 1110 {
                  settle("no_speech", nil)
                } else {
                  settle("failed", nil)
                }
              }
            }
          }
          guard let task else {
            answer("unavailable", nil)
            return
          }
          self.fileTask = task
          self.cancelFileReadback = { settle("busy", nil) }

          // A recogniser that never answers must not hold the next retry hostage.
          self.workQueue.asyncAfter(deadline: .now() + 8) {
            if self.fileTask === task { settle("failed", nil) }
          }
        }
      }
    }
  }

  /// Whether this iPhone can read speech back as words locally right now, for the current
  /// language. Asks nothing: `not_determined` means nobody has held the circle yet.
  @objc(localRecognitionStatus:rejecter:)
  func localRecognitionStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    if SFSpeechRecognizer.authorizationStatus() == .notDetermined {
      resolve("not_determined")
      return
    }
    resolveRecognizer(locale: Locale.current, mayAsk: false) { _, status in
      DispatchQueue.main.async {
        switch status {
        case .onDevice: resolve("available")
        case .denied: resolve("denied")
        default: resolve("unavailable")
        }
      }
    }
  }

  // MARK: - Permissions

  private func requestMicrophone(completion: @escaping (Bool) -> Void) {
    if #available(iOS 17.0, *) {
      AVAudioApplication.requestRecordPermission { granted in completion(granted) }
    } else {
      AVAudioSession.sharedInstance().requestRecordPermission { granted in completion(granted) }
    }
  }

  private var microphonePermissionState: String {
    if #available(iOS 17.0, *) {
      switch AVAudioApplication.shared.recordPermission {
      case .undetermined: return "ask"
      case .denied: return "denied"
      case .granted: return "granted"
      @unknown default: return "denied"
      }
    }
    switch AVAudioSession.sharedInstance().recordPermission {
    case .undetermined: return "ask"
    case .denied: return "denied"
    case .granted: return "granted"
    @unknown default: return "denied"
    }
  }

  private var microphonePermissionIsGranted: Bool {
    microphonePermissionState == "granted"
  }

  /// What recognition can be done for `locale`, on this iPhone.
  ///
  /// Hands back a recogniser only when speech recognition is authorised **and** the
  /// recogniser supports on-device recognition **and** is available now. Anything else is a
  /// complete answer — the recording is made either way.
  ///
  /// `mayAsk` is the explicit permission boundary. Live capture and background read-back
  /// both pass `false`; the separate first-use preparation call owns the system prompt.
  private func resolveRecognizer(
    locale: Locale,
    mayAsk: Bool,
    completion: @escaping (SFSpeechRecognizer?, Recognition) -> Void
  ) {
    let decide: (SFSpeechRecognizerAuthorizationStatus) -> Void = { status in
      guard status == .authorized else {
        completion(nil, .denied)
        return
      }
      guard
        let speechRec = SFSpeechRecognizer(locale: locale),
        speechRec.supportsOnDeviceRecognition,
        speechRec.isAvailable
      else {
        completion(nil, .unavailable)
        return
      }
      completion(speechRec, .onDevice)
    }

    let status = SFSpeechRecognizer.authorizationStatus()
    if status == .notDetermined, mayAsk {
      SFSpeechRecognizer.requestAuthorization { answered in decide(answered) }
    } else {
      decide(status)
    }
  }

  /// **The only way a recognition task is created in this module.**
  ///
  /// Returns nil — and so no task, and no request that anything is appended to — unless the
  /// recogniser supports on-device recognition and the request requires it. Apple ignores
  /// `requiresOnDeviceRecognition` where support is missing, so setting the flag is not
  /// enough on its own: the support check is what makes the flag mean anything.
  static func onDeviceTask(
    recognizer: SFSpeechRecognizer,
    request: SFSpeechRecognitionRequest,
    resultHandler: @escaping (SFSpeechRecognitionResult?, Error?) -> Void
  ) -> SFSpeechRecognitionTask? {
    guard recognizer.supportsOnDeviceRecognition else { return nil }
    request.requiresOnDeviceRecognition = true
    guard request.requiresOnDeviceRecognition else { return nil }
    return recognizer.recognitionTask(with: request, resultHandler: resultHandler)
  }

  /// A retained recording's location, only when it is one of ours and is there.
  ///
  /// Paths arrive from JavaScript and are relative to Documents. Anything that is not a
  /// plain file directly under `chinotto/audio/` is refused rather than normalised.
  private func retainedAudioURL(_ relativePath: String) -> URL? {
    let prefix = "chinotto/audio/"
    guard relativePath.hasPrefix(prefix) else { return nil }
    let name = String(relativePath.dropFirst(prefix.count))
    guard
      !name.isEmpty,
      !name.contains("/"),
      !name.hasPrefix("."),
      name.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil
    else { return nil }

    let directory = documentsDirectory.appendingPathComponent(prefix, isDirectory: true)
      .standardizedFileURL
    let url = directory.appendingPathComponent(name).standardizedFileURL
    guard url.deletingLastPathComponent().path == directory.path else { return nil }
    guard FileManager.default.fileExists(atPath: url.path) else { return nil }
    return url
  }

  // MARK: - Session

  private func startSession(
    options: NSDictionary?,
    recognizer speechRec: SFSpeechRecognizer?,
    recognition status: Recognition,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    isStarting = false
    guard UIApplication.shared.applicationState == .active else {
      let message = "Voice capture cannot start while Chinotto is in the background."
      DispatchQueue.main.async { reject("E_VOICE_BACKGROUND", message, nil) }
      return
    }
    if isListening {
      let message = "A voice capture is already active."
      DispatchQueue.main.async { reject("E_VOICE_BUSY", message, nil) }
      return
    }
    lastTranscript = ""
    committedTranscript = ""
    currentSegmentTranscript = ""
    heardSpeech = false
    currentSegmentHeardAudio = false
    silenceSeconds = 0
    isFinalizing = false
    didEmitFinal = false
    recognitionRestartCount = 0
    audioFile = nil
    audioRelativePath = nil
    currentRecordingPath = options?["audioFileName"] as? String
    recordedFrames = 0
    captureGeneration &+= 1
    let generation = captureGeneration
    receivedInput = false
    recordedSampleRate = 0
    audioWriteFailure = nil
    lastLevelEmitAt = 0
    request = nil
    task = nil

    if let continuous = options?["continuous"] as? Bool {
      continuousMode = continuous
    } else {
      continuousMode = true
    }
    if continuousMode {
      maxDurationSeconds = 300
      silenceStopSeconds = 0
    } else {
      maxDurationSeconds = burstMaxDurationSeconds
      silenceStopSeconds = burstSilenceStopSeconds
    }

    // No local recogniser is not a reason to refuse to listen. It means this recording
    // has no words yet — which the record already knows how to say.
    recognizer = speechRec
    recognition = status

    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(
        .playAndRecord,
        mode: .measurement,
        options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers]
      )
      try session.setActive(true, options: .notifyOthersOnDeactivation)
    } catch {
      DispatchQueue.main.async {
        reject("E_VOICE_CAPTURE", error.localizedDescription, error)
        self.emitError(code: "audio_session", message: error.localizedDescription)
      }
      return
    }

    let audioEngine = AVAudioEngine()
    let input = audioEngine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      tearDownAudioSilently()
      let message = "No microphone input is available."
      DispatchQueue.main.async { reject("E_VOICE_CAPTURE", message, nil) }
      return
    }
    engine = audioEngine

    // Opened BEFORE the recogniser, so the recording is already under way by the time
    // anything can go wrong with transcription. A failure here is reported and does not
    // stop the capture: hearing yourself back later is better than nothing, but not being
    // able to speak at all is worse than either.
    if let fileName = options?["audioFileName"] as? String {
      openAudioFile(named: fileName, sourceFormat: format)
    }

    input.removeTap(onBus: 0)
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.workQueue.async {
        self?.processAudioBuffer(buffer, generation: generation)
      }
    }

    if let speechRec, !attachRecognitionTask(to: speechRec) {
      // Could not start locally. The recording goes ahead without words.
      recognizer = nil
      recognition = .unavailable
    }

    do {
      try audioEngine.start()
    } catch {
      tearDownAudioSilently()
      DispatchQueue.main.async {
        reject("E_VOICE_CAPTURE", error.localizedDescription, error)
        self.emitError(code: "start_failed", message: error.localizedDescription)
      }
      return
    }

    isListening = true
    startMaxDurationTimer(generation: generation)

    DispatchQueue.main.async { resolve(nil) }
    workQueue.asyncAfter(deadline: .now() + firstInputTimeoutSeconds) { [weak self] in
      guard let self, self.captureGeneration == generation, !self.receivedInput else { return }
      self.finalizeCapture(reason: "no_input", errorToEmit: nil)
    }
  }

  private func startMaxDurationTimer(generation: UInt64) {
    maxTimer?.cancel()
    let timer = DispatchSource.makeTimerSource(queue: workQueue)
    timer.schedule(deadline: .now() + maxDurationSeconds)
    timer.setEventHandler { [weak self] in
      guard let self, self.captureGeneration == generation else { return }
      self.finalizeCapture(reason: "max_duration", errorToEmit: nil)
    }
    timer.resume()
    maxTimer = timer
  }

  // MARK: - Audio + recognition

  private func processAudioBuffer(_ buffer: AVAudioPCMBuffer, generation: UInt64) {
    let sampleRate = buffer.format.sampleRate
    guard captureGeneration == generation, isListening, !isFinalizing,
          buffer.frameLength > 0, sampleRate > 0 else { return }

    // The recording first, and unconditionally. `request` may be nil because the recogniser
    // failed or was torn down mid-session; that must not cost the audio.
    writeToAudioFile(buffer)

    if !receivedInput {
      receivedInput = true
      DispatchQueue.main.async {
        self.sendEvent(withName: Self.stateEvent, body: ["state": "listening"])
      }
    }

    // Only a request that `onDeviceTask` accepted exists; without one nothing reaches
    // Speech. Silence and idle handling below run either way.
    request?.append(buffer)

    let rms = rmsFloat(buffer)
    emitLevelIfNeeded(rms: rms)
    let dt = Double(buffer.frameLength) / sampleRate

    if rms >= speechRmsThreshold {
      heardSpeech = true
      currentSegmentHeardAudio = true
      silenceSeconds = 0
    } else if continuousMode {
      if !heardSpeech {
        silenceSeconds += dt
        if silenceSeconds >= idleNoSpeechSeconds {
          finalizeCapture(reason: "idle", errorToEmit: nil)
        }
      } else if currentSegmentHeardAudio, rms < silenceRmsThreshold {
        silenceSeconds += dt
        if silenceSeconds >= continuousPhraseSilenceSeconds {
          closeRecognitionSegmentAtPause()
        }
      }
    } else if heardSpeech, rms < silenceRmsThreshold, silenceStopSeconds > 0 {
      silenceSeconds += dt
      if silenceSeconds >= silenceStopSeconds {
        finalizeCapture(reason: "silence", errorToEmit: nil)
      }
    }
  }

  /// A throttled, normalized microphone level for the UI. The bars are evidence that actual
  /// buffers are arriving; they are deliberately not a decorative loop.
  private func emitLevelIfNeeded(rms: Float) {
    let now = ProcessInfo.processInfo.systemUptime
    guard now - lastLevelEmitAt >= 0.08 else { return }
    lastLevelEmitAt = now

    let decibels = rms > 0 ? 20 * log10(Double(rms)) : -55
    let level = min(1, max(0, (decibels + 55) / 45))
    DispatchQueue.main.async {
      self.sendEvent(withName: Self.levelEvent, body: ["level": level])
    }
  }

  private func processRecognition(
    result: SFSpeechRecognitionResult?,
    error: Error?,
    generation: Int
  ) {
    // Cancelling the previous segment commonly produces one last callback. It belongs to
    // that task and must never cancel or disable the fresh task that replaced it.
    guard generation == recognitionGeneration else { return }

    if let result {
      guard isListening else { return }
      let live = result.bestTranscription.formattedString
      let liveTrimmed = live.trimmingCharacters(in: .whitespacesAndNewlines)
      if !liveTrimmed.isEmpty {
        // Speech occasionally closes a phrase with an empty final result after having sent
        // useful partials. Empty is not a correction: keep the last words of this segment.
        currentSegmentTranscript = live
        heardSpeech = true
        currentSegmentHeardAudio = true
        silenceSeconds = 0
        let display = composeDisplayTranscript(live: live)
        lastTranscript = display
        DispatchQueue.main.async {
          self.sendEvent(withName: Self.partialEvent, body: ["text": display])
        }
      }

      if result.isFinal {
        if continuousMode {
          commitSegment(currentSegmentTranscript)
          currentSegmentTranscript = ""
          currentSegmentHeardAudio = false
          silenceSeconds = 0
          emitAccumulatedTranscript()
          if !restartRecognitionTask() {
            // A derived convenience may go away; the microphone and retained audio do not.
            recognition = .failed
            disableRecognition()
          }
        } else {
          finalizeCapture(reason: "final", errorToEmit: nil)
        }
        return
      }
    }

    if error != nil {
      if !isListening { return }
      // Some locale/OS combinations report a phrase boundary as an error rather than an
      // `isFinal` result. Preserve its partial words and open the next segment either way.
      commitSegment(currentSegmentTranscript)
      currentSegmentTranscript = ""
      currentSegmentHeardAudio = false
      silenceSeconds = 0
      emitAccumulatedTranscript()
      if continuousMode, restartRecognitionTask() {
        return
      }
      recognition = .failed
      // Speech failed, not the microphone. Keep writing every buffer until the person taps
      // stop; the retained audio can be transcribed again later. Ending the capture here
      // made a derived convenience capable of truncating the canonical material.
      disableRecognition()
      return
    }
  }

  /// Ends only the current Speech request after a real acoustic pause. Audio capture never
  /// stops, so thinking for a few seconds cannot erase the words before the pause or create
  /// a hole in the retained recording.
  private func closeRecognitionSegmentAtPause() {
    guard
      continuousMode,
      isListening,
      !isFinalizing,
      currentSegmentHeardAudio,
      recognizer != nil,
      task != nil
    else { return }
    currentSegmentHeardAudio = false
    silenceSeconds = 0
    commitSegment(currentSegmentTranscript)
    currentSegmentTranscript = ""
    emitAccumulatedTranscript()
    if !restartRecognitionTask() {
      recognition = .failed
      disableRecognition()
    }
  }

  /// Keeps mic/engine running; starts a fresh recognition request for the next phrase.
  private func restartRecognitionTask() -> Bool {
    guard continuousMode, isListening, !isFinalizing, let speechRec = recognizer else { return false }
    guard recognitionRestartCount < maxRecognitionRestarts else { return false }
    recognitionRestartCount += 1

    // Invalidate the old callbacks before cancelling. `cancel()` may synchronously enqueue
    // its terminal callback; it must not restart or clear the fresh segment.
    recognitionGeneration += 1
    task?.cancel()
    task = nil
    request?.endAudio()
    request = nil

    // If the next phrase cannot be recognised locally, the recording carries on without it
    // rather than ending: the audio is what matters, and the words so far are kept.
    let attached = attachRecognitionTask(to: speechRec)
    if !attached {
      recognizer = nil
    }
    return attached
  }

  /// Starts a recognition task on a fresh request — through `onDeviceTask`, and only then
  /// keeps the request, so a buffer is appended to nothing that is not on-device.
  private func attachRecognitionTask(to speechRec: SFSpeechRecognizer) -> Bool {
    let speechRequest = SFSpeechAudioBufferRecognitionRequest()
    speechRequest.shouldReportPartialResults = true
    recognitionGeneration += 1
    let generation = recognitionGeneration

    let newTask = Self.onDeviceTask(recognizer: speechRec, request: speechRequest) {
      [weak self] result, error in
      self?.workQueue.async {
        self?.processRecognition(result: result, error: error, generation: generation)
      }
    }
    guard let newTask else {
      request = nil
      task = nil
      return false
    }
    request = speechRequest
    task = newTask
    return true
  }

  /// Lets recording continue when Speech cannot continue. Invalidate first so the task's
  /// cancellation callback cannot be mistaken for a failure of whatever comes next.
  private func disableRecognition() {
    recognitionGeneration += 1
    let failedRequest = request
    let failedTask = task
    request = nil
    task = nil
    recognizer = nil
    failedRequest?.endAudio()
    failedTask?.cancel()
  }

  private func composeDisplayTranscript(live: String) -> String {
    let liveTrim = live.trimmingCharacters(in: .whitespacesAndNewlines)
    if committedTranscript.isEmpty { return liveTrim }
    if liveTrim.isEmpty { return committedTranscript }
    return committedTranscript + " " + liveTrim
  }

  private func commitSegment(_ text: String) {
    let segment = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !segment.isEmpty else { return }
    if committedTranscript.isEmpty {
      committedTranscript = segment
    } else {
      committedTranscript += " " + segment
    }
    lastTranscript = committedTranscript
  }

  /// Reasserts the durable prefix at a phrase boundary. A blank result from the next
  /// recognition task must never make already visible words disappear.
  private func emitAccumulatedTranscript() {
    guard !committedTranscript.isEmpty else { return }
    let text = committedTranscript
    lastTranscript = text
    DispatchQueue.main.async {
      self.sendEvent(withName: Self.partialEvent, body: ["text": text])
    }
  }

  private func rmsFloat(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let data = buffer.floatChannelData else { return 0 }
    let n = Int(buffer.frameLength)
    if n == 0 { return 0 }
    var sum: Float = 0
    let channel = data[0]
    for i in 0..<n {
      let s = channel[i]
      sum += s * s
    }
    return sqrt(sum / Float(n))
  }

  // MARK: - Teardown

  private func finalizeCapture(reason: String, errorToEmit: Error?) {
    guard isListening, !isFinalizing else { return }
    isFinalizing = true
    isListening = false

    maxTimer?.cancel()
    maxTimer = nil

    if let input = engine?.inputNode { input.removeTap(onBus: 0) }
    engine?.stop()
    engine = nil

    recognitionGeneration += 1
    request?.endAudio()
    request = nil

    task?.cancel()
    task = nil
    recognizer = nil

    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)

    let audio = closeAudioFile()
    let discarded = reason == "discard"
    if discarded {
      if let path = currentRecordingPath, let file = retainedAudioURL(path) {
        try? FileManager.default.removeItem(at: file)
      }
    } else if let audio {
      writeCompletion(audio, incomplete: audioWriteFailure != nil || reason == "interruption" || reason == "background")
    }

    let text = lastTranscript
    lastTranscript = ""
    committedTranscript = ""
    currentSegmentTranscript = ""
    heardSpeech = false
    currentSegmentHeardAudio = false
    silenceSeconds = 0
    recognitionRestartCount = 0

    emitFinalIfNeeded(text: discarded ? "" : text, reason: reason, audio: discarded ? nil : audio)

    DispatchQueue.main.async {
      if let errorToEmit {
        self.emitError(code: "recognition_error", message: errorToEmit.localizedDescription)
      }
      self.sendEvent(withName: Self.stateEvent, body: ["state": "idle"])
    }

    isFinalizing = false
  }

  /// Only for a session that never started. Anything that recorded goes through
  /// `finalizeCapture`, which reports its audio.
  private func tearDownAudioSilently() {
    _ = closeAudioFile()
    maxTimer?.cancel()
    maxTimer = nil
    if let input = engine?.inputNode { input.removeTap(onBus: 0) }
    engine?.stop()
    engine = nil
    recognitionGeneration += 1
    request?.endAudio()
    request = nil
    task?.cancel()
    task = nil
    recognizer = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    isListening = false
    isStarting = false
    isFinalizing = false
  }

  private func emitFinalIfNeeded(text: String, reason: String, audio: RetainedAudio?) {
    guard !didEmitFinal else { return }
    didEmitFinal = true
    var payload: [String: Any] = [
      "text": text,
      "reason": reason,
      "recognition": recognition.rawValue,
    ]
    if let audio {
      payload["audioPath"] = audio.relativePath
      payload["durationMs"] = audio.durationMs
    }
    if let failure = audioWriteFailure {
      payload["audioFailure"] = failure
    }
    DispatchQueue.main.async {
      self.sendEvent(withName: Self.finalEvent, body: payload)
    }
  }

  // Only closed native files get receipts. JavaScript removes a receipt after the Record commit.
  private var completionsDirectory: URL {
    documentsDirectory.appendingPathComponent("chinotto/voice-completions", isDirectory: true)
  }

  private struct Completion: Codable {
    let id: String
    let path: String
    let durationMs: Int
    let at: Double
    let incomplete: Bool
  }

  private func completionURL(forID id: String) -> URL? {
    guard let uuid = UUID(uuidString: id) else { return nil }
    return completionsDirectory.appendingPathComponent(uuid.uuidString.lowercased()).appendingPathExtension("json")
  }

  private func completionURL(forPath path: String) -> URL? {
    completionURL(forID: URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent)
  }

  private func writeCompletion(_ audio: RetainedAudio, incomplete: Bool) {
    let id = URL(fileURLWithPath: audio.relativePath).deletingPathExtension().lastPathComponent
    guard let url = completionURL(forID: id) else { return }
    let receipt = Completion(id: id, path: audio.relativePath, durationMs: audio.durationMs,
      at: Date().timeIntervalSince1970 * 1000, incomplete: incomplete)
    do {
      try FileManager.default.createDirectory(at: completionsDirectory, withIntermediateDirectories: true)
      try JSONEncoder().encode(receipt).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      // The live final event still carries the file so the normal Record save can proceed.
    }
  }

  @objc(completedRecordings:rejecter:)
  func completedRecordings(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    workQueue.async {
      let folder = self.completionsDirectory
      do {
        let urls = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        let receipts = urls.compactMap { url -> [String: Any]? in
          guard url.pathExtension == "json", let data = try? Data(contentsOf: url) else { return nil }
          return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        }
        DispatchQueue.main.async { resolve(receipts) }
      } catch let error as NSError {
        DispatchQueue.main.async {
          if error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoSuchFileError { resolve([]) }
          else { reject("E_VOICE_JOURNAL", "Finished recordings could not be read.", error) }
        }
      }
    }
  }

  @objc(acknowledgeRecording:resolver:rejecter:)
  func acknowledgeRecording(_ id: String, resolver resolve: @escaping RCTPromiseResolveBlock,
                            rejecter reject: @escaping RCTPromiseRejectBlock) {
    workQueue.async {
      guard let url = self.completionURL(forID: id) else {
        DispatchQueue.main.async { reject("E_VOICE_JOURNAL", "Invalid recording ID.", nil) }
        return
      }
      do {
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
        DispatchQueue.main.async { resolve(nil) }
      } catch {
        DispatchQueue.main.async { reject("E_VOICE_JOURNAL", "Recording could not be acknowledged.", error) }
      }
    }
  }

  // MARK: - Retained audio

  /// What recognition did for a session, as JavaScript is told it.
  enum Recognition: String {
    /// Recognised on this iPhone (`requiresOnDeviceRecognition`, on a recogniser that supports it).
    case onDevice = "on_device"
    /// Not supported or not available for this language on this iPhone. No task was made.
    case unavailable
    /// Speech recognition is not authorised. No task was made.
    case denied
    /// Recognised on this iPhone until the recogniser failed. The audio is unaffected.
    case failed
  }

  struct RetainedAudio {
    let relativePath: String
    let durationMs: Int
  }

  private var documentsDirectory: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  }

  /// Opens the recording. AAC in an m4a container, at the input's own sample rate and
  /// channel count, so nothing is resampled on the way in.
  private func openAudioFile(named relativePath: String, sourceFormat: AVAudioFormat) {
    let url = documentsDirectory.appendingPathComponent(relativePath)
    do {
      try FileManager.default.createDirectory(
        at: url.deletingLastPathComponent(),
        withIntermediateDirectories: true
      )
      let settings: [String: Any] = [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: sourceFormat.sampleRate,
        AVNumberOfChannelsKey: Int(sourceFormat.channelCount),
      ]
      audioFile = try AVAudioFile(
        forWriting: url,
        settings: settings,
        commonFormat: sourceFormat.commonFormat,
        interleaved: sourceFormat.isInterleaved
      )
      audioRelativePath = relativePath
      recordedSampleRate = sourceFormat.sampleRate
    } catch {
      // Capture continues without a recording rather than refusing to listen.
      audioFile = nil
      audioRelativePath = nil
      audioWriteFailure = error.localizedDescription
    }
  }

  private func writeToAudioFile(_ buffer: AVAudioPCMBuffer) {
    guard let file = audioFile else { return }
    do {
      try file.write(from: buffer)
      recordedFrames += AVAudioFramePosition(buffer.frameLength)
    } catch {
      // Stop writing, keep what is already on disk, and say what happened. A full volume
      // mid-sentence should cost the rest of the sentence, not the whole recording.
      audioFile = nil
      audioWriteFailure = error.localizedDescription
    }
  }

  /// Closes the file and returns where it is. Nil when nothing was ever recorded.
  private func closeAudioFile() -> RetainedAudio? {
    let path = audioRelativePath
    let frames = recordedFrames
    let rate = recordedSampleRate

    // AVAudioFile finalises the container when the last reference goes.
    audioFile = nil
    audioRelativePath = nil
    recordedFrames = 0
    recordedSampleRate = 0

    guard let path, frames > 0, rate > 0 else { return nil }
    return RetainedAudio(
      relativePath: path,
      durationMs: Int((Double(frames) / rate) * 1000.0)
    )
  }

  private func emitError(code: String, message: String) {
    sendEvent(withName: Self.errorEvent, body: ["code": code, "message": message])
  }
}
