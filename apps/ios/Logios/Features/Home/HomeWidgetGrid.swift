import SwiftUI

/// What a tile on Home opens: its sheet, or straight into asking Hermes for a change.
struct WidgetSheetTarget: Identifiable, Hashable {
    var id: String
    var changing = false
}

/// Hermes's widgets on Home, two columns like the iPhone's Home Screen: small
/// is one cell, medium a whole row, large a whole row and twice as tall.
/// Tap a widget for its sheet; press and hold it, or an empty spot on Home, to edit.
struct HomeWidgetGrid: View {
    @Environment(AppStore.self) private var store
    @Binding var sheet: WidgetSheetTarget?

    @State private var frames: [String: CGRect] = [:]
    @State private var dragging: String?
    @State private var point: CGPoint = .zero
    @State private var grab: CGSize = .zero
    /// The tile just swapped with; it waits until the dragged one has left it, so two never trade back and forth.
    @State private var swapped: String?
    @GestureState private var held = false
    /// The tile a finger is on, outside editing: it gives like a card button.
    @GestureState private var pressing: String?

    static let spacing: CGFloat = 12
    nonisolated private static let space = "widgetGrid"

    var body: some View {
        let board = store.widgets
        let slots = board.home.filter { board.widget($0.id) != nil }
        let runs = board.newRuns
        if !slots.isEmpty || !runs.isEmpty {
            WidgetGridLayout(spacing: Self.spacing) {
                ForEach(Array(slots.enumerated()), id: \.element.id) { index, slot in
                    tile(slot, index: index)
                        .rise(index + 1)
                        .id(slot.id)
                        .layoutValue(key: WidgetSizeKey.self, value: slot.size)
                        // In by crossfade, so a new widget takes its placeholder's place without a jump.
                        .transition(.asymmetric(insertion: .opacity, removal: .scale(scale: 0.92).combined(with: .opacity)))
                }
                // Where each new widget will land: the board puts it at the end of Home.
                ForEach(Array(runs.enumerated()), id: \.element.id) { index, run in
                    WidgetPlaceholder(run: run)
                        .rise(slots.count + index + 1)
                        .id(run.id)
                        .layoutValue(key: WidgetSizeKey.self, value: run.size)
                        .transition(.opacity)
                }
            }
            .coordinateSpace(.named(Self.space))
            .overlay(alignment: .topLeading) { lifted }
            .onChange(of: held) { _, on in if !on { endDrag() } }
            .onChange(of: board.editing) { _, on in if !on { endDrag() } }
            .onChange(of: dragging != nil) { _, on in board.dragging = on }
            .onChange(of: pressing) { _, id in if id != nil { Haptics.press() } }
        }
    }

    // MARK: Tile

    private func tile(_ slot: HomeSlot, index: Int) -> some View {
        let board = store.widgets
        let editing = board.editing
        let isDragged = dragging == slot.id
        let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        return WidgetTileContent(id: slot.id, size: slot.size)
            // Gives under the finger like the cards' `PressStyle`.
            .scaleEffect(pressing == slot.id ? 0.96 : 1)
            .animation(Motion.snappy, value: pressing == slot.id)
            // The lifted copy follows the finger; the place it left stays open.
            .opacity(isDragged ? 0 : 1)
            .contentShape(shape)
            .contentShape(.contextMenuPreview, shape)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(Self.space)) } action: { frames[slot.id] = $0 }
            // Hold to edit Home, tap for the widget's sheet; while editing, hold and drag to move it.
            .gesture(
                LongPressGesture(minimumDuration: 0.4)
                    .updating($pressing) { down, state, _ in state = down ? slot.id : nil }
                    .onEnded { _ in board.setEditing(true) }
                    .exclusively(before: TapGesture().onEnded { open(slot.id) }),
                isEnabled: !editing
            )
            .gesture(dragGesture(slot.id).exclusively(before: TapGesture().onEnded { open(slot.id) }), isEnabled: editing)
            .contextMenu {
                if editing && dragging == nil { menu(slot) }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(board.widget(slot.id)?.title ?? "Widget")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(named: editing ? "Done" : "Edit Home") { board.setEditing(!editing) }
            .accessibilityAction(named: "Remove from Home") { board.remove(slot.id) }
            // Over the tile's own touch area, and left out of its menu's lifted preview.
            .overlay(alignment: .topLeading) {
                if editing && !isDragged {
                    RemoveBadge { board.remove(slot.id) }
                        .offset(x: -8, y: -8)
                        .transition(.scale(scale: 0.5).combined(with: .opacity))
                }
            }
            // Tile and badge rock together, around the tile's centre.
            .modifier(Wiggle(on: editing && !isDragged, seed: index))
    }

    private func open(_ id: String) {
        Haptics.tap()
        sheet = WidgetSheetTarget(id: id)
    }

    /// The tile's menu while editing: its size, a change by Hermes, off Home.
    @ViewBuilder
    private func menu(_ slot: HomeSlot) -> some View {
        let board = store.widgets
        Picker("Size", selection: Binding(get: { slot.size }, set: { board.resize(slot.id, $0) })) {
            ForEach(WidgetSize.allCases) { size in
                Text(size.title).tag(size)
            }
        }
        .pickerStyle(.palette)
        Button("Change with Hermes…", systemImage: "bubble.left") {
            sheet = WidgetSheetTarget(id: slot.id, changing: true)
        }
        Button("Remove from Home", systemImage: "minus.circle", role: .destructive) {
            board.remove(slot.id)
        }
    }

    // MARK: Dragging

    /// Hold briefly, then drag. A quick swipe still scrolls Home; holding still opens the menu.
    private func dragGesture(_ id: String) -> some Gesture {
        LongPressGesture(minimumDuration: 0.15)
            .sequenced(before: DragGesture(minimumDistance: 4, coordinateSpace: .named(Self.space)))
            .updating($held) { value, state, _ in
                if case .second(true, _?) = value { state = true }
            }
            .onChanged { value in
                guard case .second(true, let drag?) = value else { return }
                moved(id, drag)
            }
            .onEnded { _ in endDrag() }
    }

    private func moved(_ id: String, _ drag: DragGesture.Value) {
        let board = store.widgets
        guard let frame = frames[id] else { return }
        if dragging != id {
            grab = CGSize(width: drag.startLocation.x - frame.midX, height: drag.startLocation.y - frame.midY)
            point = drag.location
            withAnimation(Motion.snappy) { dragging = id }
            Haptics.press()
        }
        point = drag.location
        let center = CGPoint(x: point.x - grab.width, y: point.y - grab.height)
        if let s = swapped, frames[s]?.contains(center) != true { swapped = nil }
        guard let target = board.home.firstIndex(where: { $0.id != id && $0.id != swapped && frames[$0.id]?.contains(center) == true }) else { return }
        swapped = board.home[target].id
        board.move(id, to: target)
    }

    private func endDrag() {
        guard dragging != nil else { return }
        withAnimation(Motion.snappy) { dragging = nil }
        swapped = nil
        store.widgets.commit()
    }

    /// The tile under the finger, a little larger, above everything else.
    @ViewBuilder
    private var lifted: some View {
        if let id = dragging, let frame = frames[id], let slot = store.widgets.slot(id) {
            WidgetTileContent(id: id, size: slot.size, live: false)
                .frame(width: frame.width, height: frame.height)
                .scaleEffect(1.04)
                .offset(x: point.x - grab.width - frame.width / 2, y: point.y - grab.height - frame.height / 2)
                .allowsHitTesting(false)
                .transition(.identity)
        }
    }
}

// MARK: - Layout

private struct WidgetSizeKey: LayoutValueKey {
    static let defaultValue: WidgetSize = .medium
}

/// Two columns. Smalls pair up in a row; medium and large take a row of their
/// own at the board's own proportions, so the picture is never cut.
struct WidgetGridLayout: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 361
        let frames = Self.frames(subviews.map { $0[WidgetSizeKey.self] }, width: width, spacing: spacing)
        return CGSize(width: width, height: frames.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let frames = Self.frames(subviews.map { $0[WidgetSizeKey.self] }, width: bounds.width, spacing: spacing)
        for (view, f) in zip(subviews, frames) {
            view.place(at: CGPoint(x: bounds.minX + f.minX, y: bounds.minY + f.minY), proposal: ProposedViewSize(f.size))
        }
    }

    static func frames(_ sizes: [WidgetSize], width: CGFloat, spacing: CGFloat) -> [CGRect] {
        let cell = (width - spacing) / 2
        var y: CGFloat = 0
        var halfFull = false
        var out: [CGRect] = []
        for size in sizes {
            if size == .small {
                out.append(CGRect(x: halfFull ? cell + spacing : 0, y: y, width: cell, height: cell))
                if halfFull { y += cell + spacing }
                halfFull.toggle()
            } else {
                if halfFull { y += cell + spacing; halfFull = false }
                let h = (width / size.aspect).rounded()
                out.append(CGRect(x: 0, y: y, width: width, height: h))
                y += h + spacing
            }
        }
        return out
    }
}

// MARK: - Pieces

/// A widget's picture, or its placeholder while Hermes changes it.
struct WidgetTileContent: View {
    @Environment(AppStore.self) private var store
    var id: String
    var size: WidgetSize
    var live = true

    var body: some View {
        let board = store.widgets
        if let run = board.run(changing: id) {
            WidgetPlaceholder(run: run)
        } else {
            WidgetPicture(id: id, size: size, live: live)
        }
    }
}

/// A widget as Home shows it, drawn like the app's own cards: the board's live
/// page over its cached picture, on the card grey at the card's corners. The
/// picture stays until the page has loaded, then the two crossfade; if the page
/// fails, the picture stays.
struct WidgetPicture: View {
    @Environment(AppStore.self) private var store
    var id: String
    var size: WidgetSize
    var radius: CGFloat = Radius.card
    /// Off for small copies (pickers, the tile under a dragging finger): the picture is enough.
    var live = true
    /// The page that has finished loading, and so shows over the picture.
    @State private var loaded: URL?

    var body: some View {
        let board = store.widgets
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        let image = board.image(id, size)
        let widget = board.widget(id)
        let page = live && widget != nil && widget?.ready != false && widget?.error == nil
            ? store.api.widgetPageURL(id, size: size, scheme: board.scheme, version: widget?.version)
            : nil
        let showsPage = page != nil && loaded == page
        Palette.card
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .opacity(showsPage ? 0 : 1)
                        .transition(.opacity)
                } else if let widget, widget.error != nil || widget.ready == false {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(widget.title).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1)
                        Text(widget.error == nil ? "Not rendered yet" : "Didn't render").font(.footnote).foregroundStyle(Palette.t3)
                    }
                    .lineLimit(2)
                    .padding(16)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                }
            }
            .overlay {
                if let page {
                    LiveWidgetPage(api: store.api, url: page) { ok in
                        withAnimation(.easeOut(duration: 0.25)) { loaded = ok ? page : nil }
                    }
                    .opacity(showsPage ? 1 : 0)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }
            }
            .clipShape(shape)
            .task(id: "\(id)-\(size.rawValue)-\(board.scheme)-\(widget?.version ?? "")") {
                await board.loadImage(id, size)
            }
    }
}

/// Where a widget is being made: Hermes's eye at work and what it's doing.
struct WidgetPlaceholder: View {
    var run: WidgetRun

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            HermesEye(size: 26, mood: .thinking, interactive: false)
            Spacer(minLength: 10)
            Text("Hermes is making it")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
            TimelineView(.periodic(from: .now, by: 1)) { ctx in
                let s = max(0, Int(ctx.date.timeIntervalSince(run.startedAt)))
                HStack(spacing: 6) {
                    Text(run.activity ?? "Thinking")
                        .lineLimit(1)
                        .contentTransition(.opacity)
                    if s >= 4 {
                        Text(s < 60 ? "\(s)s" : "\(s / 60)m \(String(format: "%02d", s % 60))s")
                            .monospacedDigit()
                            .foregroundStyle(Palette.t4)
                            .fixedSize()
                    }
                }
                .font(.footnote)
                .foregroundStyle(Palette.t3)
            }
            .padding(.top, 2)
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Palette.card, in: shape)
        .animation(.easeOut(duration: 0.15), value: run.activity)
        .accessibilityElement(children: .combine)
    }
}

/// The minus in a widget's corner while editing.
private struct RemoveBadge: View {
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "minus")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Palette.t1)
                .frame(width: 26, height: 26)
                .background(Palette.raise2, in: Circle())
                .padding(6)
                .contentShape(Circle())
        }
        .buttonStyle(PressStyle(scale: 0.86))
        .padding(-6)
        .accessibilityLabel("Remove from Home")
    }
}

/// A slight, quick rock while Home is being edited, each tile out of step with
/// the next. Still when Reduce Motion is on.
private struct Wiggle: ViewModifier {
    var on: Bool
    var seed: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        let live = on && !reduceMotion
        TimelineView(.animation(paused: !live)) { ctx in
            let t = ctx.date.timeIntervalSinceReferenceDate
            content.rotationEffect(.degrees(live ? sin(t * 2 * .pi * 3.2 + Double(seed) * 2.1) * 0.6 : 0))
        }
    }
}
