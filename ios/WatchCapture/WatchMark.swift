import SwiftUI

enum WatchInk {
  static let ground = Color(red: 20 / 255, green: 20 / 255, blue: 22 / 255)
  static let action = Color(red: 251 / 255, green: 249 / 255, blue: 244 / 255)
  static let secondary = Color(red: 180 / 255, green: 180 / 255, blue: 178 / 255)
  static let live = Color(red: 159 / 255, green: 183 / 255, blue: 159 / 255)
}

struct WatchMark: View {
  var color: Color
  var centerDot = false

  var body: some View {
    Canvas { context, size in
      let scale = min(size.width, size.height) / 64
      let center = CGPoint(x: size.width / 2, y: size.height / 2)
      let ring = 27 * scale
      context.stroke(
        Path(ellipseIn: CGRect(x: center.x - ring, y: center.y - ring, width: 2 * ring, height: 2 * ring)),
        with: .color(color),
        lineWidth: (centerDot ? 3 : 6) * scale
      )
      let dot = (centerDot ? 6 : 11) * scale
      let dotY = center.y - (centerDot ? 0 : 5) * scale
      context.fill(
        Path(ellipseIn: CGRect(x: center.x - dot, y: dotY - dot, width: 2 * dot, height: 2 * dot)),
        with: .color(color)
      )
    }
    .accessibilityHidden(true)
  }
}
