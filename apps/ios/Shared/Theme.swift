import SwiftUI

/// Logios tokens, taken from the web board's `styles.css`. Pure black page,
/// quiet grey cards, four levels of white text, colour only for state and data.
enum Palette {
    static let bg = Color.black
    /// System grouped colours, so cards and native lists are the same grey.
    static let card = Color(uiColor: .secondarySystemGroupedBackground)
    static let cardPressed = Color(uiColor: .tertiarySystemGroupedBackground)
    static let raise = Color(uiColor: .secondarySystemGroupedBackground)
    static let raise2 = Color(uiColor: .tertiarySystemGroupedBackground)

    static let line = Color.white.opacity(0.08)
    static let line2 = Color.white.opacity(0.14)

    static let t1 = Color.white.opacity(0.94)
    static let t2 = Color.white.opacity(0.62)
    static let t3 = Color.white.opacity(0.40)
    static let t4 = Color.white.opacity(0.24)

    static let fill = Color.white.opacity(0.08)
    static let fill2 = Color.white.opacity(0.13)

    static let ok = Color(hex: "#2fbf4a")
    static let warn = Color(hex: "#fbb315")
    static let bad = Color(hex: "#f0524f")

    /// Provider series colours (also sent by the server per subscription).
    static func provider(_ id: String) -> Color {
        switch id {
        case "claude": Color(hex: "#e76624")
        case "gemini": Color(hex: "#338ced")
        case "chatgpt": Color(hex: "#00a888")
        case "cursor": Color(hex: "#9887ef")
        case "copilot": Color(hex: "#e24d8b")
        default: Color.white.opacity(0.6)
        }
    }
}

/// iOS 26 radii: cards match inset-grouped list sections; controls are
/// capsules; anything inside a card uses `ConcentricRectangle`.
enum Radius {
    static let card: CGFloat = 26
    static let field: CGFloat = 22
    static let control: CGFloat = 12
}

extension Color {
    init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        let r, g, b: Double
        if s.count == 6 {
            r = Double((v >> 16) & 0xff) / 255
            g = Double((v >> 8) & 0xff) / 255
            b = Double(v & 0xff) / 255
        } else {
            r = 1; g = 1; b = 1
        }
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1)
    }
}

/// Tone of a usage figure: warn from 80%, bad from 92% (100% for limits).
enum Tone {
    case normal, warn, bad

    var color: Color {
        switch self {
        case .normal: Palette.t1
        case .warn: Palette.warn
        case .bad: Palette.bad
        }
    }

    static func limit(_ used: Double) -> Tone { used >= 1 ? .bad : used >= 0.8 ? .warn : .normal }
    static func vital(_ v: Double) -> Tone { v >= 0.92 ? .bad : v >= 0.8 ? .warn : .normal }
}

// MARK: - The mark

/// The Logios mark: the disc with its bite, set in a 7×7 grid of rounded cells.
/// One mark everywhere: icon, toolbar, Hermes's avatar, widgets.
struct LogiosMark: View {
    var size: CGFloat = 20
    var color: Color = .white

    static let grid = ["..XXX..", ".XXX.X.", "XXXX..X", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX.."]

    var body: some View {
        Canvas { ctx, canvas in
            let cell = canvas.width / 7
            let gap = cell * 0.16
            let side = cell - gap
            for (y, row) in Self.grid.enumerated() {
                for (x, ch) in row.enumerated() where ch == "X" {
                    let rect = CGRect(x: CGFloat(x) * cell + gap / 2, y: CGFloat(y) * cell + gap / 2, width: side, height: side)
                    ctx.fill(Path(roundedRect: rect, cornerRadius: side * 0.22), with: .color(color))
                }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
