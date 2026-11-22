import SwiftUI
import WidgetKit

private struct CaptureEntry: TimelineEntry {
  let date: Date
}

private struct CaptureTimeline: TimelineProvider {
  func placeholder(in context: Context) -> CaptureEntry { CaptureEntry(date: .now) }

  func getSnapshot(in context: Context, completion: @escaping (CaptureEntry) -> Void) {
    completion(placeholder(in: context))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<CaptureEntry>) -> Void) {
    completion(Timeline(entries: [placeholder(in: context)], policy: .never))
  }
}

@main
struct CaptureComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ChinottoCapture", provider: CaptureTimeline()) { _ in
      WatchMark(color: WatchInk.live)
        .padding(4)
        .containerBackground(for: .widget) { Color.clear }
        .widgetURL(URL(string: "chinotto-watch://capture"))
        .accessibilityHidden(false)
        .accessibilityLabel("Record a thought")
    }
    .configurationDisplayName("Chinotto")
    .description("Tap to record a thought.")
    .supportedFamilies([.accessoryCircular])
  }
}
