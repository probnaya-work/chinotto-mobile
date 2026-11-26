import SwiftUI

enum WatchInk {
  static let ground = Color(red: 20 / 255, green: 20 / 255, blue: 22 / 255)
  static let action = Color(red: 251 / 255, green: 249 / 255, blue: 244 / 255)
  static let secondary = Color(red: 180 / 255, green: 180 / 255, blue: 178 / 255)
  static let live = Color(red: 159 / 255, green: 183 / 255, blue: 159 / 255)
}

struct WatchMark: View {
  var color: Color
  var closure = 1.0
  var arrival = 1.0

  var body: some View {
    GeometryReader { geometry in
      let scale = min(geometry.size.width, geometry.size.height) / 64
      ZStack {
        WatchMarkOutline(closure: closure)
          .stroke(color, lineWidth: 6 * scale)

        Circle()
          .fill(color)
          .frame(width: 22 * scale, height: 22 * scale)
          .scaleEffect((4 + 7 * arrival) / 11)
          .offset(y: (6 - 11 * arrival) * scale)
          .opacity(arrival)
      }
    }
    .accessibilityHidden(true)
  }
}

private struct WatchMarkOutline: Shape {
  var closure: Double

  var animatableData: Double {
    get { closure }
    set { closure = newValue }
  }

  func path(in rect: CGRect) -> Path {
    guard closure > 0 else { return Path() }
    let radius = 27 * min(rect.width, rect.height) / 64
    let center = CGPoint(x: rect.midX, y: rect.midY)
    if closure >= 1 {
      return Path(ellipseIn: CGRect(
        x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius
      ))
    }

    // Both ends travel from the bottom toward the top.
    let span = 180 * closure
    return Path { path in
      path.addArc(
        center: center, radius: radius,
        startAngle: .degrees(90 - span), endAngle: .degrees(90 + span), clockwise: false
      )
    }
  }
}
