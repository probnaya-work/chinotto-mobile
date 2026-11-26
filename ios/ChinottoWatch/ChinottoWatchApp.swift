import SwiftUI

@main
struct ChinottoWatchApp: App {
  @Environment(\.scenePhase) private var scenePhase
  @StateObject private var recorder = WatchRecorder()

  init() {
    WatchDelivery.shared.activate()
  }

  var body: some Scene {
    WindowGroup {
      WatchCaptureView(recorder: recorder)
        .onOpenURL { url in
          guard url.scheme == "chinotto-watch", url.host == "capture" else { return }
          Task { await recorder.start() }
        }
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { WatchDelivery.shared.flush() }
    }
  }
}

private struct WatchCaptureView: View {
  @ObservedObject var recorder: WatchRecorder
  @Environment(\.scenePhase) private var scenePhase
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @ScaledMetric(relativeTo: .title3) private var timerWidth = 46.0
  @State private var showingLaunch = true
  @State private var dotArrival = 0.0
  @State private var ringClosure = 0.0

  private let buttonSize: CGFloat = 56
  private let stopGap: CGFloat = 20
  private let move = Animation.timingCurve(0.16, 0.84, 0.3, 1, duration: 0.24)

  private var recording: Bool { recorder.phase == .listening }
  private var launching: Bool { showingLaunch && recorder.phase == .ready }
  private var readingWidth: CGFloat { 22 + 10 + timerWidth }

  var body: some View {
    Group {
      if let failure {
        ViewThatFits(in: .vertical) {
          recovery(failure)
          ScrollView { recovery(failure) }
        }
      } else {
        GeometryReader { geometry in
          capture(in: geometry.size)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(WatchInk.ground.ignoresSafeArea())
    .foregroundStyle(WatchInk.action)
    .task(id: scenePhase) { await playLaunch() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .background { showingLaunch = false }
    }
    .onChange(of: recorder.phase) { _, phase in
      // The complication and the record button both take priority over the launch.
      if phase != .ready { showingLaunch = false }
    }
  }

  private func capture(in size: CGSize) -> some View {
    let center = CGPoint(x: size.width / 2, y: size.height / 2)
    let rowWidth = readingWidth + stopGap + buttonSize
    let stacked = rowWidth + 8 > size.width
    let readingCenter = CGPoint(
      x: stacked ? center.x : center.x - (stopGap + buttonSize) / 2,
      y: stacked ? center.y - 34 : center.y
    )
    let stopCenter = CGPoint(
      x: stacked ? center.x : center.x + (readingWidth + stopGap) / 2,
      y: stacked ? center.y + 20 : center.y
    )

    return ZStack {
      reading
        .position(readingCenter)
        .opacity(recording ? 1 : 0)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.07).delay(recording ? 0.20 : 0), value: recording)
        .accessibilityHidden(!recording)
        .allowsHitTesting(false)

      recordControl
        .position(recording ? stopCenter : center)
        .animation(reduceMotion ? nil : move.delay(recording ? 0 : 0.07), value: recording)
    }
  }

  private var reading: some View {
    HStack(spacing: 10) {
      let peaks: [CGFloat] = [14, 22, 18, 12]
      HStack(spacing: 2) {
        ForEach(peaks.indices, id: \.self) { index in
          let level = reduceMotion ? 0.65 : 0.36 + 0.64 * recorder.levels[index]
          Rectangle()
            .fill(WatchInk.live)
            .frame(width: 4, height: peaks[index] * level)
        }
      }
      .frame(width: 22, height: 24)
      .animation(reduceMotion ? nil : .linear(duration: 0.09), value: recorder.levels)
      .accessibilityHidden(true)

      Text("\(recorder.elapsed / 60):\(recorder.elapsed % 60, specifier: "%02d")")
        .font(archivo(22, relativeTo: .title3).monospacedDigit())
        .lineLimit(1)
        .frame(width: timerWidth)
        .accessibilityLabel("Elapsed time")
        .accessibilityValue("\(recorder.elapsed) seconds")
    }
  }

  private var recordControl: some View {
    let busy = recorder.phase == .opening || recorder.phase == .saving
    return Button {
      showingLaunch = false
      if recording { recorder.keep() }
      else { Task { await recorder.start() } }
    } label: {
      ZStack {
        ZStack {
          Circle().fill(WatchInk.live).opacity(recording ? 1 : 0)
          Circle().strokeBorder(WatchInk.action, lineWidth: 1.5).opacity(recording ? 0 : 1)
          RoundedRectangle(cornerRadius: recording ? 2 : 5.5)
            .fill(recording ? WatchInk.ground : WatchInk.action)
            .frame(width: recording ? 14 : 11, height: recording ? 14 : 11)
        }
        .opacity(launching ? 0 : 1)
        .scaleEffect(launching ? 0.76 : 1)

        if launching {
          WatchMark(color: WatchInk.live, closure: ringClosure, arrival: dotArrival)
            .scaleEffect(0.76)
            .transition(.opacity.combined(with: .scale(scale: 1.2)))
        }
      }
      .frame(width: buttonSize, height: buttonSize)
      .opacity(busy ? 0.55 : 1)
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .disabled(busy)
    .accessibilityLabel(controlLabel)
  }

  private var controlLabel: LocalizedStringKey {
    switch recorder.phase {
    case .opening: "Opening microphone"
    case .listening: "Stop and save recording"
    case .saving: "Saving recording"
    default: "Start recording"
    }
  }

  private func playLaunch() async {
    guard scenePhase == .active, launching else { return }
    if reduceMotion {
      dotArrival = 1
      ringClosure = 1
    } else {
      // The scene can become active while watchOS still covers it with its launch spinner.
      try? await Task.sleep(for: .milliseconds(300))
      guard !Task.isCancelled, launching else { return }
      withAnimation(.timingCurve(0.16, 0.84, 0.3, 1, duration: 0.22)) {
        dotArrival = 1
      }
      try? await Task.sleep(for: .milliseconds(110))
      guard !Task.isCancelled, launching else { return }
      withAnimation(.timingCurve(0.45, 0.05, 0.2, 1, duration: 0.33)) {
        ringClosure = 1
      }
    }
    try? await Task.sleep(for: .milliseconds(reduceMotion ? 120 : 460))
    guard !Task.isCancelled, launching else { return }
    withAnimation(reduceMotion ? nil : move) { showingLaunch = false }
  }

  private var failure: LocalizedStringKey? {
    switch recorder.phase {
    case .permissionDenied: "microphone is off"
    case .unavailable: "couldn’t start recording"
    case .saveFailed: "couldn’t save recording"
    default: nil
    }
  }

  private func recovery(_ message: LocalizedStringKey) -> some View {
    VStack(spacing: 6) {
      Text(message)
        .font(archivo(19, relativeTo: .headline))
      if recorder.phase == .permissionDenied {
        Text("allow it in watch settings to record")
          .font(archivo(14, relativeTo: .body))
          .foregroundStyle(WatchInk.secondary)
      }
      Button {
        if recorder.phase == .saveFailed { recorder.keep() }
        else { Task { await recorder.start() } }
      } label: {
        Text("try again")
          .font(archivo(17, relativeTo: .body, action: true))
          .frame(minWidth: 44, minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
    }
    .padding(.horizontal, 16)
    .multilineTextAlignment(.center)
  }

  private func archivo(_ size: CGFloat, relativeTo style: Font.TextStyle, action: Bool = false) -> Font {
    .custom(action ? "Archivo-540-94" : "Archivo-400-100", size: size, relativeTo: style)
  }
}
