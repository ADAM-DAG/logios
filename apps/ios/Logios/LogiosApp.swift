import SwiftUI
import WidgetKit

@main
struct LogiosApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    private var store: AppStore { delegate.store }
    @State private var paired = Pairing.token != nil

    var body: some Scene {
        WindowGroup {
            Group {
                if paired {
                    RootView().id(ObjectIdentifier(store))
                } else {
                    ConnectionView { paired = true }
                }
            }
            .onChange(of: store.needsPairing) { _, expired in
                if expired {
                    store.disconnect()
                    paired = false
                    WidgetCenter.shared.reloadAllTimelines()
                }
            }
            .environment(\.openURL, OpenURLAction { url in
                ConnectionPolicy.externalLink(url) ? .systemAction : .discarded
            })
            .environment(store)
            .environmentObject(delegate)
            .preferredColorScheme(.dark)
            .tint(.white)
            .onOpenURL { url in
                guard paired else { return }
                // logios://mail, logios://hermes … from widgets; logios://hermes/<reply> from the Live Activity.
                #if DEBUG
                if url.host() == "widgets" { store.showWidgetGallery = true; return }
                if url.host() == "eye" { store.showEyeGallery = true; return }
                if url.host() == "mailthread" { store.openSampleThread(); return }
                if url.host() == "islanddemo" { HermesLive.demo(); return }
                #endif
                store.openPush(PushRoute(url: url))
            }
        }
    }
}

struct RootView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var splash = true

    var body: some View {
        @Bindable var store = store
        // Hermes isn't a page of the tab view: it slides in over the tabs like a pushed
        // screen and back out to the tab you came from, so the tab bar never jumps.
        let tabs = Binding<AppTab>(
            get: { store.tab == .hermes ? store.tabBeforeHermes : store.tab },
            set: { store.tab = $0 }
        )
        let hermesOpen = store.tab == .hermes
        ZStack {
            TabView(selection: tabs) {
                Tab(value: AppTab.home) { HomeView() } label: { tabLabel("Home", "house", .home) }
                Tab(value: AppTab.mail) { MailView() } label: { tabLabel("Mail", "envelope", .mail) }
                Tab(value: AppTab.code) { CodeView() } label: { tabLabel("Code", "terminal", .code) }
                Tab(value: AppTab.machines) { MachinesView() } label: { tabLabel("Machines", "cpu", .machines) }
                Tab(value: AppTab.hermes) { Color.clear } label: { tabLabel("Hermes", "bubble.left", .hermes) }
            }
            .onChange(of: store.tab) { _, tab in
                Haptics.selection()
                if tab == .mail { Push.askOnce() }
            }
            // The page underneath drifts left a little, as under a navigation push.
            .offset(x: hermesOpen ? -96 : 0)
            .allowsHitTesting(!hermesOpen)
            .accessibilityHidden(hermesOpen)

            if hermesOpen {
                HermesView()
                    .background(Palette.bg.ignoresSafeArea())
                    .accessibilityAddTraits(.isModal)
                    .transition(.move(edge: .trailing))
                    .zIndex(1)
            }

            ToastView().zIndex(1.5)

            if splash {
                SplashView { withAnimation(.easeOut(duration: 0.35)) { splash = false } }
                    .transition(.opacity.combined(with: .scale(scale: 1.03)))
                    .zIndex(2)
            }
        }
        .animation(Motion.smooth, value: hermesOpen)
        .background(Palette.bg)
        // A draft opened from Drafts or from a link Hermes sent.
        .sheet(item: $store.composing) { target in
            MailComposer(target: target)
        }
        #if DEBUG
        .sheet(isPresented: $store.showWidgetGallery) { WidgetGallery() }
        .sheet(isPresented: $store.showEyeGallery) { EyeGallery() }
        #endif
        // Keep the data fresh while the app is on screen.
        .task(id: phase) {
            guard phase == .active else { return }
            // Hermes's widgets change on the board, not here; pick up a new picture on every return.
            WidgetCenter.shared.reloadTimelines(ofKind: "HermesWidget")
            // Back from the background: a stream that was open then may be dead
            // without saying so, so every reply still being written is picked up anew.
            store.resumeChat(restart: true)
            store.widgets.resumeRuns()
            Task { await store.widgets.refresh() }
            while !Task.isCancelled {
                await store.refresh()
                // A reply that gave up while the board was out of reach tries again.
                store.resumeChat()
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }

    /// Outline when idle, filled in white when it's the open tab.
    private func tabLabel(_ title: String, _ icon: String, _ tab: AppTab) -> some View {
        let on = store.tab == tab
        return Label {
            Text(title)
        } icon: {
            Image(systemName: on ? "\(icon).fill" : icon)
                .environment(\.symbolVariants, .none)
        }
        .environment(\.symbolVariants, .none)
    }
}

/// The ASCII sphere decoding into place, with the wordmark resolving from
/// λόγιος, until the first snapshot is in.
struct SplashView: View {
    @Environment(AppStore.self) private var store
    var finish: () -> Void
    @State private var shownAt = Date()

    var body: some View {
        ZStack {
            Palette.bg.ignoresSafeArea()
            VStack(spacing: 28) {
                AsciiMark(rows: 22, fontSize: 9, color: Palette.t2, duration: 1.1)
                Wordmark(size: 20, playOnAppear: true)
            }
            .offset(y: -20)
        }
        .task {
            // Long enough for the intro to land; done as soon as there is data after that.
            try? await Task.sleep(for: .seconds(1.5))
            var waited = 1.5
            while !store.hasData && store.offline == nil && waited < 8 {
                try? await Task.sleep(for: .seconds(0.2))
                waited += 0.2
            }
            finish()
        }
    }
}

/// Short confirmation with undo, above the tab bar.
struct ToastView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack {
            Spacer()
            if let toast = store.toast {
                HStack(spacing: 12) {
                    Text(toast.message)
                        .font(.subheadline)
                        .foregroundStyle(Palette.t1)
                        .lineLimit(3)
                    Spacer(minLength: 4)
                    if let undo = toast.undo {
                        Button("Undo") {
                            Haptics.tap()
                            undo()
                            store.dismissToast()
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                    }
                    if let link = toast.link {
                        Button(link.label) {
                            openURL(link.url)
                            store.dismissToast()
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                    }
                }
                .padding(.horizontal, 18)
                .frame(minHeight: 50)
                .glassEffect(.regular, in: .capsule)
                .padding(.horizontal, 16)
                .padding(.bottom, 92)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .id(toast.id)
                .gesture(DragGesture(minimumDistance: 8).onEnded { v in
                    if v.translation.height > 10 { store.dismissToast() }
                })
            }
        }
        .animation(.spring(response: 0.38, dampingFraction: 0.86), value: store.toast?.id)
    }
}
