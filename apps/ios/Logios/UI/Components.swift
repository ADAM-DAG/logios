import SwiftUI

// MARK: - Motion

enum Motion {
    /// Presses, toggles, small moves.
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.82)
    /// Panels, sheets, layout shifts.
    static let smooth = Animation.spring(response: 0.42, dampingFraction: 0.86)
    /// Bars growing, meters filling. Slower, no bounce.
    static let data = Animation.spring(response: 0.75, dampingFraction: 0.92)
}

/// First reveal of a view: rises 6pt while fading in, lightly staggered by index.
struct Rise: ViewModifier {
    var index: Int
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown ? 0 : 6)
            .onAppear {
                guard !shown else { return }
                withAnimation(.spring(response: 0.32, dampingFraction: 0.9).delay(Double(min(index, 4)) * 0.025)) { shown = true }
            }
    }
}

extension View {
    func rise(_ index: Int = 0) -> some View { modifier(Rise(index: index)) }
}

// MARK: - Buttons

/// Scales to 0.96 on press and is felt.
struct PressStyle: ButtonStyle {
    var scale: CGFloat = 0.96
    var highlight: Color? = nil
    var radius: CGFloat = Radius.control

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background {
                if let highlight, configuration.isPressed {
                    RoundedRectangle(cornerRadius: radius, style: .continuous).fill(highlight)
                }
            }
            .scaleEffect(configuration.isPressed ? scale : 1)
            .animation(Motion.snappy, value: configuration.isPressed)
            .onChange(of: configuration.isPressed) { _, pressed in
                if pressed { Haptics.press() }
            }
    }
}

/// Full-width rows in a card: a fill while pressed, no scale.
struct RowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .background(configuration.isPressed ? Palette.cardPressed : Color.clear)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
            .onChange(of: configuration.isPressed) { _, pressed in
                if pressed { Haptics.press() }
            }
    }
}

enum ButtonKind { case solid, soft, ghost }

/// Native capsule buttons: prominent white for the one main action, bordered
/// grey for the rest, borderless for quiet actions. Felt on every press.
struct LButton<Label: View>: View {
    var kind: ButtonKind = .soft
    var disabled = false
    var action: () -> Void
    @ViewBuilder var label: () -> Label

    var body: some View {
        let button = Button {
            Haptics.tap()
            action()
        } label: {
            HStack(spacing: 6) { label() }
                .font(.subheadline.weight(.semibold))
        }
        .buttonBorderShape(.capsule)
        .controlSize(.regular)
        .disabled(disabled)

        switch kind {
        case .solid: button.buttonStyle(.borderedProminent).tint(.white).foregroundStyle(.black)
        case .soft: button.buttonStyle(.bordered).tint(.white).foregroundStyle(Palette.t1)
        case .ghost: button.buttonStyle(.borderless).foregroundStyle(Palette.t2)
        }
    }
}

// MARK: - Card

/// A grey panel on the black page, shaped like an iOS inset-grouped section.
/// It is a container shape, so anything inside drawn with `ConcentricRectangle`
/// gets corners concentric with the card.
struct Card<Content: View>: View {
    var padded = true
    @ViewBuilder var content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 0, content: content)
            .padding(padded ? 18 : 0)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card, in: shape)
            .clipShape(shape)
            .containerShape(shape)
    }
}

/// Title row inside a card: title, optional count, optional trailing view.
struct CardHeader<Trailing: View>: View {
    var title: String
    var count: String? = nil
    /// Shows a chevron after the title: the header leads somewhere.
    var chevron = false
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 6) {
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(Palette.t1)
            if let count { Text(count).font(.title3).monospacedDigit().foregroundStyle(Palette.t3) }
            if chevron {
                Image(systemName: "chevron.forward")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.t4)
            }
            Spacer(minLength: 8)
            trailing()
        }
        .frame(minHeight: 26)
    }
}

extension CardHeader where Trailing == EmptyView {
    init(title: String, count: String? = nil, chevron: Bool = false) {
        self.title = title
        self.count = count
        self.chevron = chevron
        self.trailing = { EmptyView() }
    }
}

/// A card header that pushes a screen, Health-style: title and chevron.
struct CardLink<Trailing: View>: View {
    var title: String
    var count: String? = nil
    var route: Route
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        NavigationLink(value: route) {
            CardHeader(title: title, count: count, chevron: true, trailing: trailing)
                .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle(scale: 0.98))
    }
}

extension CardLink where Trailing == EmptyView {
    init(title: String, count: String? = nil, route: Route) {
        self.init(title: title, count: count, route: route) { EmptyView() }
    }
}

/// A plain text action in a card header, in the tint like a system text button.
struct HeaderLink: View {
    var title: String
    var action: () -> Void
    var body: some View {
        Button(title) {
            Haptics.tap()
            action()
        }
        .buttonStyle(.borderless)
        .font(.subheadline)
        .foregroundStyle(Palette.t2)
    }
}

// MARK: - Meter

/// Thin bar for a usage figure. `pace` draws a tick where usage would be if spent evenly.
struct Meter: View {
    var value: Double
    var pace: Double? = nil
    var tone: Tone = .normal
    var height: CGFloat = 4
    @State private var grown = false

    var body: some View {
        // Every bar is `height` tall. The pace tick is drawn over it and never
        // sizes it, so bars with and without a tick look the same.
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Palette.fill)
                    .frame(height: height)
                Capsule().fill(tone.color)
                    .frame(width: max(value > 0 ? height : 0, geo.size.width * value.clamped01 * (grown ? 1 : 0)), height: height)
            }
            .frame(width: geo.size.width, height: height, alignment: .leading)
            .overlay(alignment: .leading) {
                if let pace, pace > 0.01, pace < 0.99 {
                    Capsule().fill(Palette.t3)
                        .frame(width: 1.5, height: height + 6)
                        .offset(x: geo.size.width * pace - 0.75)
                }
            }
        }
        .frame(height: height)
        .onAppear { withAnimation(Motion.data.delay(0.1)) { grown = true } }
        .animation(Motion.data, value: value)
        .accessibilityElement()
        .accessibilityValue(Fmt.percent(value.clamped01))
    }
}

// MARK: - Small pieces

struct Dot: View {
    var color: Color
    var size: CGFloat = 7
    var body: some View { Circle().fill(color).frame(width: size, height: size) }
}

/// The system activity indicator.
struct Spinner: View {
    var size: CGFloat = 13
    var color: Color = Palette.t2

    var body: some View {
        ProgressView()
            .progressViewStyle(.circular)
            .controlSize(size <= 12 ? .mini : .small)
            .tint(color)
            .frame(width: max(16, size), height: max(16, size))
            .accessibilityLabel("Working")
    }
}

/// Initials in a circle (people) or a rounded square (services).
struct Avatar: View {
    var name: String
    var square = false
    var size: CGFloat = 36

    var body: some View {
        let letters = Fmt.initials(name.isEmpty ? "?" : name)
        ZStack {
            if square {
                RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).fill(Palette.fill)
            } else {
                Circle().fill(Palette.fill)
            }
            Text(letters).font(.system(size: size * 0.36, weight: .medium)).foregroundStyle(Palette.t2)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// One quiet line where a feed's data would be: "T3 Code isn't reporting".
struct SourceNote: View {
    @Environment(AppStore.self) private var store
    var id: SourceID

    var body: some View {
        if store.source(id) != nil {
            HStack(spacing: 8) {
                Dot(color: Palette.warn, size: 6)
                Text("\(id.name) isn't reporting").font(.subheadline).foregroundStyle(Palette.t3)
            }
        }
    }
}

// MARK: - Layout

/// Wraps children onto new lines, left-aligned.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var lineSpacing: CGFloat = 4

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { y += line + lineSpacing; x = 0; line = 0 }
            x += s.width + spacing
            line = max(line, s.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + line)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX && x + s.width > bounds.maxX { y += line + lineSpacing; x = bounds.minX; line = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            line = max(line, s.height)
        }
    }
}

// MARK: - Status line

struct StatusItem: Identifiable {
    var id: String
    var value: Int?
    var text: String? = nil
    var label: String
    var note: (String, Color)? = nil
    var warn = false
    var action: () -> Void
}

/// One slim row of figures at the top of a view. Each links to what it counts.
struct StatusLine: View {
    var items: [StatusItem]

    var body: some View {
        FlowLayout(spacing: 4, lineSpacing: 2) {
            ForEach(items) { item in
                Button(action: item.action) {
                    HStack(spacing: 6) {
                        if item.warn { Dot(color: Palette.warn, size: 6) }
                        if let v = item.value {
                            Text(item.text ?? "\(v)")
                                .font(.subheadline.weight(.semibold)).monospacedDigit()
                                .foregroundStyle(Palette.t1)
                                .contentTransition(.numericText(value: Double(v)))
                        }
                        Text(item.label).font(.subheadline).foregroundStyle(Palette.t3)
                        if let note = item.note {
                            Text("·").font(.subheadline).foregroundStyle(Palette.t4)
                            Text(note.0).font(.subheadline).foregroundStyle(note.1)
                        }
                    }
                    .padding(.horizontal, 8)
                    .frame(height: 32)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressStyle(highlight: Palette.fill, radius: 8))
            }
        }
        .padding(.horizontal, -8)
        .animation(Motion.smooth, value: items.map(\.value))
    }
}
