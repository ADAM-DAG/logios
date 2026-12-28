import AppKit
import SwiftUI
import UserNotifications

@MainActor
func confirmAction(_ title: String, _ detail: String, _ verb: String) -> Bool {
  let alert = NSAlert()
  alert.messageText = title
  alert.informativeText = detail
  alert.addButton(withTitle: "Cancel")
  alert.addButton(withTitle: verb)
  return alert.runModal() == .alertSecondButtonReturn
}

enum BoardPage: String, CaseIterable {
  case home = "Home"
  case mail = "Mail"
  case code = "Code"
  case machines = "Machines"
  var symbol: String {
    switch self {
    case .home: "house"
    case .mail: "tray"
    case .code: "chevron.left.forwardslash.chevron.right"
    case .machines: "desktopcomputer"
    }
  }
}

@Observable @MainActor
final class NativeBoard {
  let api: DashboardAPI
  let host: String?
  let name: String
  weak var dashboard: Dashboard?
  @ObservationIgnored private(set) var view = NSView()
  @ObservationIgnored private var updates: Task<Void, Never>?
  let inbox: MailStore
  let chat: AskStore
  let voice = DashboardVoice()
  let planner = SetupPlan()
  var snapshot: Payload = .null
  var catalog: Payload = .null
  var catalogRevision = 0
  @ObservationIgnored private var widgetRevision = 0
  var widgets: Payload = .null { didSet { widgetRevision += 1 } }
  var serviceID: String?
  var page: BoardPage = .home
  var navigationInTitleBar = false
  func canSplitAsk(width: CGFloat) -> Bool { width >= (page == .mail ? 1150 : 930) }
  var thread: Payload?
  var machine: Payload?
  var asking = false
  var palette = false
  var plans = false
  var setupVisible = false
  var signedOut = false
  var loading = false
  var error = ""
  var feedback = ""
  var hosts = [String]()
  var notifications = false
  var editHome = false
  var note = ""
  var widgetEditor: Payload?
  var layouts = [String: DashboardCards]()
  var services: [Payload] { catalog["services"].list }
  var overview: Payload { snapshot["overview"] }
  var defaults: UserDefaults { dashboard?.hub?.owner.prefs ?? .standard }
  var notificationKey: String {
    "dashboard.notifications." + (host.map { "stack." + $0 } ?? "companion")
  }

  init(_ api: DashboardAPI, host: String?, dashboard: Dashboard) {
    self.api = api
    self.host = host
    name = host?.or("Docker on this Mac") ?? "This Mac"
    self.dashboard = dashboard
    inbox = MailStore(api: api)
    chat = AskStore(api: api)
    inbox.board = self
    chat.board = self
    notifications = defaults.bool(forKey: notificationKey)
    layouts = DashboardCards.load(host: host, defaults: defaults)
    reloadMachines()
  }

  func mount(in content: NSView, below other: NSView?) {
    let root = NSHostingView(rootView: BoardView(board: self))
    root.sizingOptions = []
    root.frame = content.bounds
    root.autoresizingMask = [.width, .height]
    view = root
    content.addSubview(root, positioned: .below, relativeTo: other)
    updates = Task { [weak self] in
      await self?.start()
      while !Task.isCancelled {
        do { try await Task.sleep(for: .seconds(30)) } catch { break }
        guard let self, !self.signedOut else { break }
        if self.notifications || (self.view.window?.isVisible == true && !self.view.isHidden) {
          await self.refresh()
        }
      }
    }
  }

  func start() async {
    do {
      let startup = try await api.call("services?startup=1")
      catalog = startup
      if !startup["ready"].flag, host == nil { setupVisible = true }
      if notifications { try await loadCatalog() }
    } catch { report(error) }
    await refresh()
  }

  func stop() {
    updates?.cancel()
    voice.cancel()
    chat.cancel()
    api.close()
    view.removeFromSuperview()
    view = NSView()
  }

  func signOut() {
    execute {
      try await self.api.call("logout", "POST")
      self.signedOut = true
      self.updates?.cancel()
      self.voice.cancel()
      self.chat.cancel()
      self.api.close()
      guard let dashboard = self.dashboard else { return }
      if dashboard.active === self { dashboard.finishSettings() }
      if dashboard.stackBoard === self { dashboard.disconnectStack() }
    }
  }

  func report(_ issue: Error) {
    if issue is CancellationError || (issue as? URLError)?.code == .cancelled { return }
    if (issue as? BoardError)?.code == 401 {
      signedOut = true
      voice.cancel()
      chat.cancel()
      updates?.cancel()
      if dashboard?.active === self { dashboard?.finishSettings() }
    }
    error = issue.localizedDescription
  }

  func execute(_ success: String = "", _ work: @escaping @MainActor () async throws -> Void) {
    error = ""
    feedback = ""
    Task {
      do {
        try await work()
        if !success.isEmpty { feedback = success }
      } catch { report(error) }
    }
  }

  func refresh(fresh: Bool = false) async {
    guard !loading, !signedOut else { return }
    loading = true
    defer { loading = false }
    do {
      let requestedWidgets = widgetRevision
      async let cards = api.call("widgets")
      let next = try await api.call(fresh ? "snapshot?fresh=1" : "snapshot")
      try Task.checkCancellation()
      if notifications && snapshot != .null { checkAlerts(next) }
      snapshot = next
      let layout = try await cards
      if requestedWidgets == widgetRevision { widgets = layout }
      if page == .mail { await inbox.load(fresh: fresh) }
    } catch { report(error) }
  }

  func loadCatalog(fresh: Bool = false) async throws {
    catalog = try await api.call(fresh ? "services?fresh=1" : "services")
    catalogRevision += 1
  }
  func reloadMachines() { hosts = dashboard?.machines.hosts ?? [] }
  func setupTools(_ goal: String = "") {
    planner.stage = .tools
    showSetup(goal)
  }
  func signInAgain() {
    if let host { dashboard?.connect(host) } else { dashboard?.signIn() }
  }
  func showSetup(_ goal: String = "") {
    dashboard?.finishSettings()
    voice.cancel()
    asking = false
    if !goal.isEmpty {
      planner.goal = goal
      planner.stage = .tools
    }
    setupVisible = true
    execute { try await self.loadCatalog() }
  }
  func settings(_ pane: MacPane, service: String? = nil) {
    guard dashboard?.canInteract(self) == true else { return }
    dashboard?.hub?.open(pane)
    serviceID = service
  }
  func go(_ destination: BoardPage) {
    if page != destination { feedback = "" }
    page = destination
    voice.cancel()
    asking = false
    palette = false
  }
  func ask(_ prompt: String = "") {
    if !prompt.isEmpty { chat.draft = prompt }
    asking = true
    chat.focus += 1
  }
  func open(_ address: String) {
    if let url = URL(string: address) { dashboard?.openExternal(url, from: self) }
  }
  func download(_ path: String, name: String) {
    guard dashboard?.canInteract(self) == true else { return }
    let save = NSSavePanel()
    save.nameFieldStringValue = (name as NSString).lastPathComponent
    save.isExtensionHidden = false
    guard save.runModal() == .OK, let url = save.url else { return }
    execute("Attachment saved") {
      let bytes = try await self.api.data(path, attachment: true)
      try await Task.detached { try bytes.write(to: url, options: .atomic) }.value
    }
  }

  func enableNotifications(_ enabled: Bool) async throws {
    if enabled {
      guard
        try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
      else {
        throw BoardError("Allow Logios in System Settings → Notifications, then try again.")
      }
    }
    notifications = enabled
    defaults.set(enabled, forKey: notificationKey)
  }
  func notify(_ title: String) {
    guard notifications else { return }
    let content = UNMutableNotificationContent()
    content.title = "Logios · " + name
    content.body = title
    content.sound = .default
    UNUserNotificationCenter.current().add(
      .init(identifier: UUID().uuidString, content: content, trigger: nil)
    ) { _ in }
  }
  private func checkAlerts(_ next: Payload) {
    if next["digest"]["at"] != .null && next["digest"]["at"] != snapshot["digest"]["at"] {
      notify("Your briefing is ready.")
    }
    if next["mailCounts"]["needs"].int > snapshot["mailCounts"]["needs"].int {
      notify("New mail needs your attention.")
    }
    if catalog["preferences"]["serviceAlerts"].flag {
      for service in next["overview"]["services"].list {
        if let old = overview["services"].list.first(where: { $0.id == service.id }),
          old["status"] != service["status"]
        {
          notify("A service is " + (service["status"] == "up" ? "back online." : "unavailable."))
        }
      }
    }
  }
}

struct BoardView: View {
  @Bindable var board: NativeBoard
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    GeometryReader { geo in
      VStack(spacing: 0) {
        if board.signedOut {
          ContentUnavailableView {
            Label("Signed out", systemImage: "lock")
          } description: {
            Text(board.name)
          } actions: {
            Button("Sign in again") {
              board.signInAgain()
            }
            if !board.error.isEmpty { Text(board.error).foregroundStyle(.secondary) }
          }
        } else {
          BoardFeedback(board: board)
          if board.setupVisible {
            SetupView(board: board, plan: board.planner)
          } else {
            if !board.navigationInTitleBar {
              BoardNavigation(board: board, windowWidth: geo.size.width)
                .padding(.horizontal, geo.size.width < 630 ? 8 : 16)
                .frame(height: 46).background(Color(white: 0.065))
            }
            Divider()
            let split = board.canSplitAsk(width: geo.size.width)
            HStack(spacing: 0) {
              if split || !board.asking {
                Group {
                  switch board.page {
                  case .home: HomeView(board: board)
                  case .mail: InboxView(store: board.inbox, board: board)
                  case .code: CodeView(board: board)
                  case .machines: FleetView(board: board)
                  }
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
              }
              if board.asking {
                if split { Divider() }
                AskView(store: board.chat, board: board)
                  .frame(width: split ? min(440, geo.size.width * 0.35) : nil)
                  .transition(.move(edge: .trailing))
              }
            }.animation(reduceMotion ? nil : .snappy(duration: 0.2), value: board.asking)
          }
        }
      }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .background(Color.black)
    .environment(
      \.openURL,
      OpenURLAction { url in
        board.open(url.absoluteString)
        return .handled
      }
    )
    .boardSheet(isPresented: $board.palette) { BoardPalette(board: board) }
    .boardSheet(isPresented: $board.plans) { PlanEditor(board: board) }
  }

}

struct BoardFeedback: View {
  let board: NativeBoard
  var body: some View {
    if !board.error.isEmpty || !board.feedback.isEmpty {
      HStack {
        Text(board.error.or(board.feedback)).textSelection(.enabled).lineLimit(4)
        Spacer()
        if !board.error.isEmpty {
          Button("Refresh") {
            board.error = ""
            Task { await board.refresh(fresh: true) }
          }
        }
        Button("Dismiss", systemImage: "xmark") {
          board.error = ""
          board.feedback = ""
        }.labelStyle(.iconOnly)
      }.padding(10).background(.white.opacity(0.08))
        .task(id: board.feedback) {
          let message = board.feedback
          guard !message.isEmpty else { return }
          do { try await Task.sleep(for: .seconds(4)) } catch { return }
          if board.feedback == message { board.feedback = "" }
        }
    }
  }
}

struct BoardPalette: View {
  let board: NativeBoard
  @State private var query = ""
  @FocusState private var focus: Bool
  private var commands: [(String, String, () -> Void)] {
    var rows = BoardPage.allCases.map { page in (page.rawValue, page.symbol, { board.go(page) }) }
    rows += [
      ("Ask", "bubble.left", { board.ask() }),
      (
        "Compose mail", "square.and.pencil",
        {
          board.go(.mail)
          board.inbox.compose()
        }
      ),
      ("Plans and limits", "gauge", { board.plans = true }),
      (
        "Edit Home", "slider.horizontal.3",
        {
          board.go(.home)
          board.editHome = true
        }
      ),
      ("Set up Logios", "wand.and.stars", { board.showSetup() }),
    ]
    for pane in MacPane.allCases where pane != .hermes || (board.host?.isEmpty == false) {
      rows.append((pane.rawValue, pane.symbol, { board.settings(pane) }))
    }
    return rows.filter { query.isEmpty || $0.0.localizedCaseInsensitiveContains(query) }
  }
  private func choose(_ work: @escaping () -> Void) {
    board.palette = false
    Task {
      await Task.yield()
      work()
    }
  }
  var body: some View {
    VStack {
      TextField("Find a command", text: $query).focused($focus).textFieldStyle(.roundedBorder)
        .onSubmit { if let first = commands.first { choose(first.2) } }
      ScrollView {
        VStack {
          ForEach(commands, id: \.0) { item in
            Button {
              choose(item.2)
            } label: {
              Label(item.0, systemImage: item.1).frame(maxWidth: .infinity, alignment: .leading)
                .padding(6).contentShape(Rectangle())
            }.buttonStyle(.plain)
          }
        }
      }
      Button("Close") { board.palette = false }.keyboardShortcut(.cancelAction)
    }.padding(18).frame(width: 350, height: 360).onAppear { focus = true }
  }
}

struct BoardCard<Content: View>: View {
  let title: String
  let icon: String
  @ViewBuilder let content: () -> Content
  init(_ title: String, _ icon: String, @ViewBuilder content: @escaping () -> Content) {
    self.title = title
    self.icon = icon
    self.content = content
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 13) {
      Label(title, systemImage: icon).font(.system(size: 14, weight: .semibold))
      content()
    }.padding(18).frame(maxWidth: .infinity, alignment: .leading)
      .boardSurface()
  }
}

extension View {
  // Use an opaque neutral surface so the desktop tint cannot bleed into a sheet.
  func boardSheet<Content: View>(
    isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
    @ViewBuilder content: @escaping () -> Content
  ) -> some View {
    let graphite = Color(white: 0.095)
    return sheet(isPresented: isPresented, onDismiss: onDismiss) {
      content()
        .background(graphite.ignoresSafeArea())
        .presentationBackground(graphite)
        .preferredColorScheme(.dark)
    }
  }

  func boardAction() -> some View {
    buttonStyle(ToolButtonStyle(inset: 12, active: true))
      .background(.white.opacity(0.078), in: Capsule())
  }

  func boardSurface(white: Double = 0.068) -> some View {
    let shape = RoundedRectangle(cornerRadius: 19, style: .continuous)
    return background(Color(white: white), in: shape)
      .overlay { shape.strokeBorder(.white.opacity(0.075)).allowsHitTesting(false) }
  }
}

struct BoardRowStyle: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .padding(.horizontal, 9).padding(.vertical, 5)
      .background(
        .white.opacity(configuration.isPressed ? 0.11 : hovering ? 0.065 : 0),
        in: RoundedRectangle(cornerRadius: 10, style: .continuous)
      )
      .contentShape(Rectangle())
      .onHover { hovering = $0 }
      .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: hovering)
      .padding(.horizontal, -9).padding(.vertical, -5)
  }
}

struct BoardRow: View {
  let title: String
  var detail = ""
  var value = ""
  var symbol = "chevron.right"
  var action: () -> Void
  var body: some View {
    Button(action: action) {
      HStack(spacing: 10) {
        VStack(alignment: .leading, spacing: 4) {
          Text(title).lineLimit(2)
          if !detail.isEmpty {
            Text(detail).font(.callout).foregroundStyle(.secondary).lineLimit(2)
          }
        }
        Spacer()
        if !value.isEmpty { Text(value).monospacedDigit().foregroundStyle(.secondary) }
        Image(systemName: symbol).font(.caption).foregroundStyle(.secondary)
      }.contentShape(Rectangle())
    }.buttonStyle(BoardRowStyle())
  }
}

extension Payload {
  var title: String { self["title"].text.or(self["name"].text).or(self["label"].text).or(id) }
  var when: String { value > 0 ? date.formatted(.relative(presentation: .named)) : "" }
  var bytes: String { ByteCountFormatter.string(fromByteCount: Int64(int), countStyle: .file) }
}
func newID() -> String { UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "") }
