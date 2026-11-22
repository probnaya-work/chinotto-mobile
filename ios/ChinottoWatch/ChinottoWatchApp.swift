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
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ViewThatFits(in: .vertical) {
      panel(spacing: 12)
      panel(spacing: 5)
      ScrollView { panel(spacing: 8) }
    }
    .padding(.horizontal, 9)
    .padding(.bottom, 4)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(WatchInk.ground.ignoresSafeArea())
    .foregroundStyle(WatchInk.action)
    .task(id: recorder.phase) {
      guard recorder.phase == .saved else { return }
      try? await Task.sleep(for: .seconds(3))
      if !Task.isCancelled { recorder.clearConfirmation() }
    }
  }

  private func panel(spacing: CGFloat) -> some View {
    VStack(spacing: spacing) {
      switch recorder.phase {
      case .ready:
        captureButton
      case .opening:
        Text("opening microphone…")
          .font(archivo(15, relativeTo: .body))
      case .listening:
        listening
      case .saving:
        Text("keeping it…")
          .font(archivo(18, relativeTo: .headline))
      case .saved:
        WatchMark(color: WatchInk.action, centerDot: true)
          .frame(width: 30, height: 30)
        Text("saved on watch")
          .font(archivo(21, relativeTo: .title2))
        Text("will send when nearby")
          .font(archivo(14, relativeTo: .body))
          .foregroundStyle(WatchInk.secondary)
      case .permissionDenied:
        Text("microphone is off")
          .font(archivo(19, relativeTo: .headline))
        Text("allow it in watch settings to record")
          .font(archivo(14, relativeTo: .body))
          .foregroundStyle(WatchInk.secondary)
        action("try again") { Task { await recorder.start() } }
      case .unavailable:
        Text("couldn’t start recording")
          .font(archivo(19, relativeTo: .headline))
        action("try again") { Task { await recorder.start() } }
      case .saveFailed:
        Text("couldn’t save recording")
          .font(archivo(19, relativeTo: .headline))
        action("try again", perform: recorder.keep)
      }
    }
    .multilineTextAlignment(.center)
  }

  private var captureButton: some View {
    Button {
      Task { await recorder.start() }
    } label: {
      VStack(spacing: 10) {
        WatchMark(color: WatchInk.action, centerDot: true)
          .frame(width: 55, height: 55)
        Text("record")
          .font(archivo(16, relativeTo: .body, action: true))
      }
      .frame(maxWidth: .infinity, minHeight: 86)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel("record a thought")
  }

  private var listening: some View {
    Group {
      HStack(spacing: 5) {
        Circle().fill(WatchInk.live).frame(width: 7, height: 7)
          .accessibilityHidden(true)
        Text("listening")
          .font(archivo(15, relativeTo: .body))
          .foregroundStyle(WatchInk.secondary)
        Spacer(minLength: 0)
      }
      HStack(spacing: 3) {
        ForEach(recorder.levels.indices, id: \.self) { index in
          let level = reduceMotion ? 0 : recorder.levels[index]
          Capsule()
            .fill(WatchInk.live)
            .frame(width: 2.5, height: 4 + 25 * level)
        }
      }
      .frame(height: 30)
      .accessibilityHidden(true)
      Text("\(recorder.elapsed / 60):\(recorder.elapsed % 60, specifier: "%02d")")
        .font(archivo(25, relativeTo: .title2).monospacedDigit())
        .accessibilityLabel("\(recorder.elapsed) seconds")
      action("keep", perform: recorder.keep)
        .accessibilityHint("saves the recording on this watch")
    }
  }

  private func action(_ title: String, perform: @escaping () -> Void) -> some View {
    Button(action: perform) {
      Text(title)
        .font(archivo(17, relativeTo: .body, action: true))
        .frame(maxWidth: .infinity, minHeight: 44)
        .foregroundStyle(WatchInk.ground)
        .background(WatchInk.action, in: RoundedRectangle(cornerRadius: 9))
    }
    .buttonStyle(.plain)
  }

  private func archivo(_ size: CGFloat, relativeTo style: Font.TextStyle, action: Bool = false) -> Font {
    .custom(action ? "Archivo-540-94" : "Archivo-400-100", size: size, relativeTo: style)
  }
}
