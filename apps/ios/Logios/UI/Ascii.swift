import SwiftUI

/// Logios's ASCII art: the mark as a lit sphere drawn in type, with the same
/// bite out of its upper right. Light comes from the upper left.
enum AsciiSphere {
    private static let ramp = Array(" .,:;-=+*#%@")
    /// Monospace cells are taller than wide; this keeps the sphere round.
    private static let aspect = 0.56
    private static let bite = (x: 0.42, y: -0.4, r: 0.31)
    private static let light: [Double] = {
        let l = [-0.55, -0.62, 0.56]
        let n = sqrt(l.map { $0 * $0 }.reduce(0, +))
        return l.map { $0 / n }
    }()

    private static func shade(_ u: Double, _ v: Double) -> Double {
        let d = u * u + v * v
        if d > 1 { return -1 }
        if pow(u - bite.x, 2) + pow(v - bite.y, 2) < bite.r * bite.r { return -1 }
        let z = sqrt(1 - d)
        let lit = max(0, u * light[0] + v * light[1] + z * light[2])
        return 0.12 + 0.88 * pow(lit, 1.2)
    }

    /// The sphere as lines of text, `rows` tall.
    static func render(rows: Int) -> String {
        let cols = Int((Double(rows) / aspect).rounded())
        let S = 3
        var lines: [String] = []
        for r in 0..<rows {
            var line = ""
            for c in 0..<cols {
                var sum = 0.0, hit = 0
                for i in 0..<S {
                    for j in 0..<S {
                        let u = ((Double(c) + (Double(i) + 0.5) / Double(S)) / Double(cols)) * 2 - 1
                        let v = ((Double(r) + (Double(j) + 0.5) / Double(S)) / Double(rows)) * 2 - 1
                        let b = shade(u * 1.04, v * 1.04)
                        if b >= 0 { sum += b; hit += 1 }
                    }
                }
                let coverage = Double(hit) / Double(S * S)
                let level = hit > 0 ? (sum / Double(hit)) * min(1, coverage * 1.6) : 0
                line.append(ramp[min(ramp.count - 1, Int((level * Double(ramp.count - 1)).rounded()))])
            }
            lines.append(line)
        }
        // Trim trailing spaces per line but keep the block aligned.
        return lines.map { String($0.reversed().drop(while: { $0 == " " }).reversed()) }.joined(separator: "\n")
    }
}

private let noise = Array("!<>-_\\/[]{}=+*^?#%@$&")

/// Text that arrives scrambled and settles character by character.
/// Spaces and line breaks never scramble, so the shape holds while it decodes.
struct DecodingText: View {
    var target: String
    var duration: Double = 0.9
    var run = true
    var font: Font = .system(size: 9, design: .monospaced)
    var color: Color = Palette.t3
    var lineSpacing: CGFloat = 0

    @State private var start = Date()
    @State private var settle: [Double] = []
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !run || reduceMotion || done)) { ctx in
            Text(frame(at: ctx.date))
                .font(font)
                .foregroundStyle(color)
                .lineSpacing(lineSpacing)
                .fixedSize()
        }
        .onAppear {
            start = .now
            let chars = Array(target)
            settle = chars.indices.map { i in Double(i) / Double(max(1, chars.count)) * 0.55 + Double.random(in: 0...0.45) }
        }
        .accessibilityHidden(true)
    }

    private var done: Bool { Date().timeIntervalSince(start) > duration + 0.1 && !settle.isEmpty }

    private func frame(at date: Date) -> String {
        guard run, !reduceMotion, !settle.isEmpty else { return target }
        let t = min(1, date.timeIntervalSince(start) / duration)
        if t >= 1 { return target }
        var out = ""
        for (i, ch) in target.enumerated() {
            if ch.isWhitespace || t >= settle[i] { out.append(ch) } else { out.append(noise[Int.random(in: 0..<noise.count)]) }
        }
        return out
    }
}

/// The ASCII sphere. Decodes into place when it appears.
struct AsciiMark: View {
    var rows = 14
    var fontSize: CGFloat = 8
    var color: Color = Palette.t3
    var decode = true
    var duration = 0.9

    var body: some View {
        DecodingText(
            target: AsciiSphere.render(rows: rows),
            duration: duration,
            run: decode,
            font: .system(size: fontSize, weight: .regular, design: .monospaced),
            color: color,
            lineSpacing: -fontSize * 0.18
        )
    }
}

/// "logios" in mono. On tap (and on the splash) it turns back into λόγιος and
/// resolves letter by letter, each Greek letter lined up with its Latin one.
struct Wordmark: View {
    var size: CGFloat = 17
    var color: Color = Palette.t1
    var playOnAppear = false

    private static let latin = Array("logios")
    private static let greek = Array("λόγιος")
    @State private var shown = Wordmark.latin
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 0) {
            ForEach(shown.indices, id: \.self) { i in
                Text(String(shown[i]))
                    .font(.system(size: size, weight: .semibold, design: .monospaced))
                    .frame(width: size * 0.62)
                    .contentTransition(.opacity)
            }
        }
        .foregroundStyle(color)
        .accessibilityElement()
        .accessibilityLabel("Logios")
        .onTapGesture { play() }
        .onAppear { if playOnAppear { play(delay: 0.35) } }
    }

    func play(delay: Double = 0) {
        guard !reduceMotion else { return }
        shown = Self.greek
        let order = Self.latin.indices.shuffled()
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(delay + 0.26))
            for i in order {
                withAnimation(.easeOut(duration: 0.12)) { shown[i] = Self.latin[i] }
                try? await Task.sleep(for: .seconds(0.07))
            }
        }
    }
}
