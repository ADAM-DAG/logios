import SwiftUI

/// Home: only what to act on. Two numbers, Hermes's widgets, his briefing,
/// the limits that are left, and machines only when something is off.
/// Long-press anything for the detail; hold an empty spot or a widget to edit
/// the widgets. The tabs hold the rest.
struct HomeView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.colorScheme) private var colorScheme
    @State private var widgetSheet: WidgetSheetTarget?
    @State private var connecting = Pairing.token == nil
    @State private var adding = false
    /// The visible height, so the empty spot below the cards can be held to edit Home.
    @State private var viewport: CGFloat = 0
    /// Everything fits on screen: editing then doesn't scroll.
    @State private var fits = false

    var body: some View {
        @Bindable var store = store
        let board = store.widgets
        NavigationStack(path: $store.homePath) {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        OfflineBanner().rise(0)
                        MachineAlerts().rise(0)
                        GlanceTiles().rise(0)
                        HomeWidgetGrid(sheet: $widgetSheet)
                        BriefingCard(compact: true).rise(1)
                        LimitsLeftCard().rise(2)
                    }
                    .animation(Motion.smooth, value: store.machines.map(\.online))
                    .padding(.horizontal, 16)
                    .padding(.top, 4)
                    .padding(.bottom, 24)
                    .frame(minHeight: viewport, alignment: .top)
                    // Only the spots no card covers: hold to edit Home's widgets, tap to finish.
                    .background {
                        Color.clear
                            .contentShape(Rectangle())
                            .onTapGesture { if board.editing { board.setEditing(false) } }
                            .onLongPressGesture(minimumDuration: 0.5) { board.setEditing(true) }
                    }
                    // No pull to refresh while editing.
                    .background { ScrollBounce(on: !board.editing) }
                }
                .onScrollGeometryChange(for: ScrollFit.self) { g in
                    ScrollFit(content: g.contentSize.height, visible: g.containerSize.height - g.contentInsets.top - g.contentInsets.bottom)
                } action: { _, f in
                    viewport = f.visible
                    fits = f.content <= f.visible + 1
                }
                .scrollDisabled((board.editing && fits) || board.dragging)
                .onChange(of: board.landed) { _, id in
                    guard let id else { return }
                    board.landed = nil
                    // After the grid has made room for it.
                    Task {
                        try? await Task.sleep(for: .milliseconds(120))
                        withAnimation(Motion.smooth) { proxy.scrollTo(id) }
                    }
                }
                .scrollIndicators(.hidden)
                .background(Palette.bg)
                .onChange(of: colorScheme, initial: true) { _, scheme in board.dark = scheme != .light }
                .refreshable {
                    async let widgets: Void = board.refresh()
                    await store.refresh()
                    await widgets
                }
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Server", systemImage: "gearshape") { connecting = true }
                    }
                    ToolbarItem(placement: .topBarLeading) {
                        HStack(spacing: 9) {
                            LogiosMark(size: 20)
                            Wordmark(size: 18)
                        }
                        .padding(.leading, 4)
                    }
                    .sharedBackgroundVisibility(.hidden)
                    if board.editing {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button("Add widget", systemImage: "plus") {
                                Haptics.tap()
                                adding = true
                            }
                        }
                        ToolbarSpacer(.fixed, placement: .topBarTrailing)
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done", systemImage: "checkmark") { board.setEditing(false) }
                        }
                    }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .routes()
            .sheet(item: $widgetSheet) { target in
                WidgetSheet(id: target.id, changing: target.changing)
            }
            .sheet(isPresented: $connecting) { ConnectionView() }
            .sheet(isPresented: $adding) {
                AddWidgetSheet().presentationDetents([.medium, .large])
            }
        }
        .task {
            await board.refresh()
            board.resumeRuns()
        }
        .onDisappear { board.setEditing(false) }
    }
}

private struct ScrollFit: Equatable {
    var content: CGFloat
    var visible: CGFloat
}

/// Turns the enclosing scroll view's bounce on or off. Off, it can't be
/// pulled past its top, so pull to refresh can't start. SwiftUI's own
/// `refreshable` can't be switched off without rebuilding the scroll view.
private struct ScrollBounce: UIViewRepresentable {
    var on: Bool

    func makeUIView(context: Context) -> UIView {
        let v = UIView()
        v.isUserInteractionEnabled = false
        v.backgroundColor = .clear
        return v
    }

    func updateUIView(_ view: UIView, context: Context) {
        let on = on
        DispatchQueue.main.async {
            var v = view.superview
            while let s = v, !(s is UIScrollView) { v = s.superview }
            (v as? UIScrollView)?.bounces = on
        }
    }
}

/// Shown at the top of a view when the server can't be reached.
struct OfflineBanner: View {
    @Environment(AppStore.self) private var store
    @State private var trying = false

    var body: some View {
        if let message = store.offline {
            Card {
                HStack(spacing: 12) {
                    Dot(color: Palette.warn, size: 7)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(message).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1)
                        if store.hasData, store.generatedAt > 0 {
                            Text("Showing data from \(Fmt.agoText(store.generatedAt))").font(.footnote).foregroundStyle(Palette.t3)
                        }
                    }
                    Spacer(minLength: 8)
                    LButton(kind: .soft, disabled: trying) {
                        Task {
                            trying = true
                            await store.refresh()
                            trying = false
                        }
                    } label: {
                        if trying { Spinner(size: 12) } else { Text("Retry") }
                    }
                }
            }
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

extension AppStore {
    /// Open this conversation on top of the current tab.
    func openMail(_ id: String) {
        guard mail(id) != nil else { return }
        push(.mail(id))
    }
}
