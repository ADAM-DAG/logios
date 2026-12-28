import AppKit
import CryptoKit
import SwiftUI

@MainActor
final class Dashboard: NSObject, ObservableObject, NSWindowDelegate {
  let companion: Companion
  private var child: Process?
  private var lifetime: Pipe?
  private var port: Int?
  private(set) var window: NSWindow?
  lazy var setup = ServerSetup(dashboard: self)
  private(set) var localBoard: NativeBoard?
  private var starting = false
  private var stopping = false
  private var connection: Process?
  private var connectionInput: Pipe?
  private var stackLogin: Task<DashboardAPI?, Never>?
  private(set) var stackBoard: NativeBoard?
  private var stackPort: Int?
  private var installingSpeech = false
  weak var hub: MacHub?
  private var bar: DashboardBar?
  private var content: NSView?
  private var settingsView: NSView?
  var settingsVisible: Bool { settingsView != nil }
  private(set) var remoteVisible = false
  var active: NativeBoard? { remoteVisible ? stackBoard : localBoard }
  private var activeView: NSView? { active?.view }
  private func updateVisibility() {
    localBoard?.view.isHidden = settingsVisible || remoteVisible
    stackBoard?.view.isHidden = settingsVisible || !remoteVisible
    placeholder?.isHidden = settingsVisible || remoteVisible
    bar?.display(settingsVisible ? nil : active)
  }

  func canInteract(_ board: NativeBoard) -> Bool {
    !stopping && child?.isRunning == true && window?.isVisible == true
      && window?.isMiniaturized == false && board === active && !board.signedOut
  }
  var acceptsSetup: Bool {
    guard let localBoard else { return false }
    return !settingsVisible && canInteract(localBoard)
  }
  func openExternal(_ url: URL, from board: NativeBoard) {
    guard canInteract(board), ["https", "http"].contains(url.scheme),
      url.user == nil, url.password == nil, url.host != nil,
      ![port, stackPort].compactMap({ $0 }).contains(url.port ?? -1),
      !url.absoluteString.lowercased().contains("ticket=")
    else { return }
    NSWorkspace.shared.open(url)
  }

  private var placeholder: NSView?
  private(set) var stackName = ""
  @Published private(set) var connecting: String? { didSet { updateBar() } }
  @Published var problem: String? { didSet { updateBar() } }
  private var retryHost: String?
  var canRetry: Bool { retryHost != nil && problem != nil }
  private var pending: Destination?
  var archive: URL {
    companion.executable.deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Resources/Logios-Setup.zip")
  }
  private var localMail = MailApproval()
  @Published private(set) var sharing: Sharing = .off
  @Published private(set) var sharingError: String?
  private var statsTask: Task<Void, Never>?
  private var remoteMail = MailApproval()
  private(set) var connectedHost = ""

  init(_ companion: Companion) { self.companion = companion }

  static func installMenus(_ main: NSMenu, hub: MacHub? = nil) {
    let app = NSMenu(title: "Logios")
    app.addItem(
      withTitle: "About Logios", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Settings…", action: #selector(MacHub.settings), keyEquivalent: ",")
      .target = hub
    app.addItem(.separator())
    app.addItem(
      withTitle: "Hide Logios", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(
      withTitle: "Quit Logios", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.insertItem(withTitle: "Logios", action: nil, keyEquivalent: "", at: 0).submenu = app
    let file = NSMenu(title: "File")
    file.addItem(
      withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    file.addItem(.separator())
    file.addItem(withTitle: "Open Dashboard", action: #selector(MacHub.show), keyEquivalent: "0")
      .target = hub
    file.addItem(withTitle: "Machines…", action: #selector(MacHub.machines), keyEquivalent: "")
      .target = hub
    file.addItem(withTitle: "Set Up Logios…", action: #selector(MacHub.setup), keyEquivalent: "")
      .target = hub
    main.insertItem(withTitle: "File", action: nil, keyEquivalent: "", at: 1).submenu = file
    let windows = NSMenu(title: "Window")
    windows.addItem(
      withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windows.addItem(
      withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    main.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = windows
    NSApp.windowsMenu = windows
    let help = NSMenu(title: "Help")
    help.addItem(withTitle: "Logios Guide", action: #selector(MacHub.guide), keyEquivalent: "?")
      .target = hub
    help.addItem(
      withTitle: "Keyboard Shortcuts…", action: #selector(MacHub.shortcuts), keyEquivalent: ""
    ).target = hub
    main.addItem(withTitle: "Help", action: nil, keyEquivalent: "").submenu = help
    NSApp.helpMenu = help
  }

  private static var checkingBundle = false

  // Exercise the packaged executable and companion without starting the menu
  // agent, global shortcuts, a user profile or a saved SSH connection.
  static func checkBundle(_ app: NSApplication) {
    checkingBundle = true
    app.setActivationPolicy(.accessory)
    let home = FileManager.default.temporaryDirectory.appendingPathComponent(
      "Logios-check-" + newID())
    let dashboard = Dashboard(Companion(executable: Companion.bundled.executable, home: home))
    Task {
      var passed = false
      dashboard.show()
      for _ in 0..<300 {
        try? await Task.sleep(for: .milliseconds(50))
        if let board = dashboard.localBoard, board.setupVisible && board.snapshot != .null,
          board.widgets != .null, board.error.isEmpty, board.view.window === dashboard.window
        {
          board.setupVisible = false
          for page in BoardPage.allCases {
            board.go(page)
            try? await Task.sleep(for: .milliseconds(150))
            board.view.layoutSubtreeIfNeeded()
            board.view.displayIfNeeded()
          }
          passed =
            board.error.isEmpty && board.inbox.workspace["mac"].flag && board.inbox.boxes.isEmpty
          break
        }
      }
      dashboard.stop()
      print(
        passed
          ? "Packaged native app and isolated companion passed." : "Packaged native check failed.")
      exit(passed ? 0 : 1)
    }
    app.run()
  }

  static func present(_ window: NSWindow) {
    if window.isMiniaturized { window.deminiaturize(nil) }
    #if LOGIOS_TEST
      // Keep an ordered window for the close/reopen checks, but
      // never composite test content over the user's desktop or take focus.
      window.alphaValue = 0
      window.ignoresMouseEvents = true
      window.collectionBehavior = [.transient, .ignoresCycle]
      window.orderBack(nil)
    #else
      if checkingBundle {
        window.alphaValue = 0
        window.ignoresMouseEvents = true
        window.orderBack(nil)
        return
      }
      NSApp.unhide(nil)
      NSApp.activate()
      window.makeKeyAndOrderFront(nil)
    #endif
  }

  func show() {
    guard !stopping else { return }
    if let window {
      if !window.isKeyWindow || !window.isVisible || window.isMiniaturized { Self.present(window) }
      return
    }
    let frame = NSRect(x: 0, y: 0, width: 1100, height: 790)
    #if LOGIOS_TEST
      typealias DashboardWindow = MacTest.Window
    #else
      typealias DashboardWindow = NSWindow
    #endif
    let panel = DashboardWindow(
      contentRect: frame,
      styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    panel.title = "Logios"
    panel.titlebarAppearsTransparent = true
    panel.titleVisibility = .hidden
    panel.appearance = NSAppearance(named: .darkAqua)
    panel.backgroundColor = .black
    panel.minSize = NSSize(width: 390, height: 440)
    panel.isReleasedWhenClosed = false
    panel.isRestorable = false
    panel.delegate = self
    guard let container = panel.contentView else { return }
    let header = DashboardBar(
      self, frame: NSRect(x: 0, y: frame.height - 46, width: frame.width, height: 46))
    container.addSubview(header)
    bar = header
    let area = NSView(frame: NSRect(x: 0, y: 0, width: frame.width, height: frame.height - 46))
    area.autoresizingMask = [.width, .height]
    container.addSubview(area)
    content = area
    panel.center()
    #if !LOGIOS_TEST
      if !Self.checkingBundle { panel.setFrameAutosaveName("LogiosDashboard") }
    #endif
    window = panel
    Self.present(panel)
    start()
  }

  private func status(_ failed: Bool) {
    placeholder?.removeFromSuperview()
    guard let content else { return }
    let host = NSHostingView(rootView: DashboardStatus(failed: failed, dashboard: self))
    host.frame = content.bounds
    host.autoresizingMask = [.width, .height]
    content.addSubview(host, positioned: .below, relativeTo: settingsView)
    placeholder = host
    updateVisibility()
  }

  func start() {
    guard !starting, child == nil, !stopping else { return }
    starting = true
    status(false)
    updateBar()
    let input = Pipe()
    let output = Pipe()
    let helper = companion.process("companion", input: input, output: output)
    helper.terminationHandler = { [weak self] process in
      Task { @MainActor in
        if let self, self.child === process, !self.stopping { self.failed() }
      }
    }
    child = helper
    lifetime = input
    do { try helper.run() } catch {
      failed()
      return
    }
    Task {
      let link = await Task.detached { try? Companion.dashboardLink(output) }.value
      guard self.child === helper, !stopping else { return }
      guard let link, helper.isRunning else {
        failed()
        return
      }
      port = link.port
      guard let client = try? await localMail.prepare(link) else {
        if self.child === helper { failed() }
        return
      }
      guard self.child === helper, !stopping else {
        client.close()
        return
      }
      starting = false
      mountLocal(client)
      let navigating = pending != nil
      navigateIfReady()
      updateBar()
      if !navigating { await openPreferredDashboard() }
    }
  }

  func windowDidBecomeKey(_ notification: Notification) {
    if settingsVisible {
      hub?.owner.refreshShortcuts()
      hub?.objectWillChange.send()
    }
  }
  func windowDidResignKey(_ notification: Notification) {
    hub?.owner.bindings.cancel()
    hub?.owner.functionMonitor.endTest()
  }

  func windowWillMiniaturize(_ notification: Notification) { active?.voice.cancel() }

  func windowWillClose(_ notification: Notification) {
    active?.voice.cancel()
    hub?.owner.bindings.cancel()
    hub?.owner.functionMonitor.endTest()
    setup.stopLogin()
  }

  func stop() {
    stopping = true
    setup.stopLogin()
    disconnectStack()
    localBoard?.stop()
    localMail.close()
    try? lifetime?.fileHandleForWriting.close()
    if let child, child.isRunning { child.terminate() }
  }

  private func failed() {
    setup.stopLogin()
    disconnectStack()
    if let child, child.isRunning { child.terminate() }
    child = nil
    starting = false
    port = nil
    try? lifetime?.fileHandleForWriting.close()
    lifetime = nil
    localBoard?.stop()
    localBoard = nil
    localMail.close()
    localMail = MailApproval()
    objectWillChange.send()
    pending = nil
    status(true)
    updateBar()
  }

  private func mountLocal(_ api: DashboardAPI) {
    guard let content else { return }
    placeholder?.removeFromSuperview()
    placeholder = nil
    localBoard?.stop()
    let board = NativeBoard(api, host: nil, dashboard: self)
    localBoard = board
    board.mount(in: content, below: settingsView)
    updateVisibility()
    objectWillChange.send()
  }

  func displaySettings(_ pane: MacPane) {
    guard let content, let hub else { return }
    if settingsVisible && hub.pane == pane { return }
    active?.voice.cancel()
    hub.pane = pane
    let opening = settingsView == nil
    if opening {
      let host = NSHostingView(
        rootView: MacSettings(hub: hub, keys: hub.owner.bindings, dashboard: self))
      host.sizingOptions = []
      host.frame = content.bounds
      host.autoresizingMask = [.width, .height]
      content.addSubview(host)
      settingsView = host
    }
    updateVisibility()
    window?.makeFirstResponder(settingsView)
    if opening { updateBar() }
  }

  func openDashboardSettings(_ section: String) {
    guard let board = active else { return }
    board.serviceID = section == "speech" ? "speech" : nil
    displaySettings(MacPane.allCases.first(where: { $0.destination == section }) ?? .services)
  }

  func finishSettings() { dismissSettings() }

  func dismissSettings() {
    guard let settingsView else { return }
    hub?.owner.bindings.cancel()
    hub?.owner.functionMonitor.endTest()
    settingsView.removeFromSuperview()
    self.settingsView = nil
    if let content { activeView?.frame = content.bounds }
    updateVisibility()
    window?.makeFirstResponder(activeView)
    updateBar()
  }

  enum Destination: String { case setup, speech, models }
  func showSetup() { openLocal(.setup) }

  func openLocal(_ destination: Destination) {
    show()
    selectStack(false)
    pending = destination
    if localBoard == nil && !starting { start() }
    navigateIfReady()
  }

  private func navigateIfReady() {
    guard let destination = pending, let localBoard else { return }
    pending = nil
    if destination == .setup {
      localBoard.planner.stage = .welcome
      localBoard.showSetup()
    } else {
      openDashboardSettings(destination.rawValue)
    }
  }

  func updateBar() { bar?.update() }

  @objc func retry() {
    if let retryHost { connect(retryHost) }
  }

  func connectionFailed(_ stack: StackInstall) {
    guard !stopping, connection == nil else { return }
    retryHost = stack.host
    problem =
      stack.local
      ? "Check Docker and the local dashboard."
      : "Couldn’t open \(stack.label). Check SSH and the running dashboard."
  }

  func signIn() {
    selectStack(false)
    guard let child, child.isRunning, let port, let localBoard else {
      show()
      return
    }
    Task {
      guard let data = try? await companion.run("ticket"), child.isRunning,
        self.child === child
      else { return }
      let ticket = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .newlines)
      guard ticket.wholeMatch(of: #/[a-f0-9]{64}/#) != nil,
        let url = URL(string: "http://127.0.0.1:\(port)/#ticket=\(ticket)")
      else { return }
      let session = MailApproval()
      guard let api = try? await session.prepare(url), self.child === child,
        self.localBoard === localBoard
      else {
        localBoard.error = "Can’t sign in. Retry or reopen Logios."
        return
      }
      localMail.close()
      localMail = session
      finishSettings()
      mountLocal(api)
      show()
    }
  }

  func approve(_ action: String, item: Payload, board: NativeBoard) async throws -> Bool {
    guard canInteract(board), !settingsVisible else { throw CancellationError() }
    var payload = item.picking(["id", "account", "mailbox", "to", "subject"])
    payload["action"] = .string(action)
    if action == "trash" {
      payload = payload.with(item.picking(["uid", "validity", "gmailId"]).fields)
      payload["to"] = item["address"]
    } else {
      payload = payload.with(
        item.picking(["base", "kind", "cc", "bcc", "text", "files", "formatting"]).fields)
    }
    let session = remoteVisible ? remoteMail : localMail
    guard session.api === board.api,
      let signature = session.confirm(payload.json, machine: board.name),
      canInteract(board), session.api === board.api
    else { return false }
    try await board.api.call(
      "mail/approve", "POST", JSONDecoder().decode(Payload.self, from: Data(signature.utf8)))
    return true
  }

  func installDictation(on board: NativeBoard) async throws -> String {
    guard canInteract(board), remoteVisible, !connectedHost.isEmpty, let port = stackPort,
      !installingSpeech,
      let stack = try? StackInstall(
        request: ["target": "ssh", "starter": "no"], value: connectedHost)
    else { throw BoardError("Connect an SSH dashboard first.") }
    #if !LOGIOS_TEST
      guard
        confirmAction(
          "Set up dictation on \(stack.label)?",
          "Download Whisper and its speech model, then restart the dashboard if needed. This ends direct ChatGPT sessions.",
          "Set up dictation"),
        canInteract(board), connection?.isRunning == true
      else { throw CancellationError() }
    #endif
    installingSpeech = true
    defer { installingSpeech = false }
    let home = companion.home
    let archive = archive
    let result = try await Task.detached {
      try stack.run(action: "addDictation", archive: archive, home: home, dashboardPort: port)
    }.value
    guard canInteract(board) else { throw CancellationError() }
    return result["error"] ?? result["state"] ?? "Check the service and try again."
  }
}

extension Dashboard {
  func openPreferredDashboard() async {
    let host = ServerSetup.startupHost(companion.home)
    guard !host.isEmpty, connection == nil, !stopping else { return }
    guard let stack = try? StackInstall(request: ["target": "ssh", "starter": "no"], value: host)
    else { return }
    do {
      try await openStack(stack, archive: archive)
    } catch is CancellationError {
      return
    } catch {
      connectionFailed(stack)
    }
  }

  func openStack(_ stack: StackInstall, archive: URL, section: String? = nil) async throws {
    guard !stopping, let container = content, localBoard != nil else {
      throw AppFailure.generationFailed
    }
    if connection != nil { disconnectStack() }
    problem = nil
    retryHost = nil
    let process = try stack.process(action: "openStack", archive: archive, home: companion.home)
    let input = Pipe()
    let output = Pipe()
    process.standardInput = input
    process.standardOutput = output
    try process.run()
    connection = process
    connectionInput = input
    connecting = stack.label
    let link = await Task.detached { try? Companion.dashboardLink(output) }.value
    guard connection === process, process.isRunning, !stopping, let link,
      let tunnelPort = link.port, (1024...65535).contains(tunnelPort), tunnelPort != port
    else {
      guard connection === process else { throw CancellationError() }
      disconnectStack()
      throw AppFailure.generationFailed
    }
    process.terminationHandler = { [weak self] ended in
      Task { @MainActor in
        guard let self, self.connection === ended else { return }
        self.disconnectStack()
        self.retryHost = stack.host
        self.problem = "Disconnected from \(stack.label). You’re on this Mac."
      }
    }
    let session = MailApproval()
    let login = Task { try? await session.prepare(link) }
    stackLogin = login
    let request = await login.value
    guard connection === process, !stopping else { throw CancellationError() }
    stackLogin = nil
    guard process.isRunning, let request else {
      disconnectStack()
      throw AppFailure.generationFailed
    }
    remoteMail = session
    stackPort = tunnelPort
    stackName = stack.label
    connectedHost = stack.local ? "" : stack.host
    let board = NativeBoard(request, host: stack.host, dashboard: self)
    stackBoard = board
    board.mount(in: container, below: nil)
    connecting = nil
    selectStack(true)
    refreshMachines()
    if let section, ["models", "speech"].contains(section) { openDashboardSettings(section) }
    startSharing()
  }

  var speechHost: String { remoteVisible ? stackName : "" }

  func speechStatus() async throws -> MailApproval.Speech {
    if !remoteVisible { return try await localMail.speech() }
    let session = remoteMail
    let service = try await session.speech()
    guard session === remoteMail, connection?.isRunning == true else { throw CancellationError() }
    return service
  }

  func speechTest(_ sample: Data, host: String) async throws -> String {
    let session = remoteVisible ? remoteMail : localMail
    guard host == speechHost else { throw CancellationError() }
    let result = try await session.transcribe(sample, language: "en", whisperOnly: false)
    guard host == speechHost, session === (remoteVisible ? remoteMail : localMail)
    else { throw CancellationError() }
    return result.text
  }

  func dictate(_ audio: Data, language: String, host: String?) async throws -> ResultText {
    let session = remoteMail
    guard host == stackName, connection?.isRunning == true else { throw DictationError.unreachable }
    // This endpoint rejects custom providers. Never fall back to the general
    // transcription endpoint, even if a dashboard is downgraded mid-session.
    try Task.checkCancellation()
    let result = try await session.transcribe(audio, language: language, whisperOnly: true)
    guard session === remoteMail else { throw DictationError.unreachable }
    return result
  }

  func configureSpeech() {
    displaySettings(.services)
    openDashboardSettings("speech")
  }

  enum Sharing: String {
    case off = "Off"
    case starting = "Connecting…"
    case active = "Sharing"
    case retrying = "Retrying…"
    case stopping = "Stopping…"
  }

  func setSharing(_ enabled: Bool, with name: String) {
    guard !name.isEmpty else { return }
    do {
      try machines.setSharing(enabled, with: name)
      sharingError = nil
    } catch {
      sharingError = "Couldn’t save your sharing preference."
      if enabled { return }
    }
    objectWillChange.send()
    guard name == stackName, let connection, connection.isRunning else { return }
    if enabled {
      startSharing()
      return
    }
    guard let statsTask else { return }
    statsTask.cancel()
    self.statsTask = nil
    sharing = .stopping
    let remote = remoteMail
    Task {
      await statsTask.value
      if connection.isRunning { await remote.revokeStats() }
      guard self.connection === connection else { return }
      sharing = .off
    }
  }

  private func startSharing() {
    guard let connection, connection.isRunning, statsTask == nil, sharing != .stopping,
      machines.sharing.contains(stackName)
    else { return }
    let remote = remoteMail
    sharing = .starting
    statsTask = Task { [weak self] in
      while let self, self.connection === connection, connection.isRunning, !Task.isCancelled {
        do {
          try await remote.report(from: self.localMail)
          if !Task.isCancelled { self.sharing = .active }
        } catch {
          if !Task.isCancelled { self.sharing = .retrying }
        }
        try? await Task.sleep(for: .seconds(10))
      }
    }
  }

  func selectStack(_ remote: Bool) {
    finishSettings()
    guard stackBoard != nil else {
      if !remote, connecting != nil { disconnectStack() }
      return
    }
    if remote != remoteVisible { active?.voice.cancel() }
    remoteVisible = remote
    updateVisibility()
    window?.title = remote ? "Logios · " + stackName : "Logios · This Mac"
    window?.makeFirstResponder(activeView)
    objectWillChange.send()
    updateBar()
  }

  @objc func disconnectStack() {
    statsTask?.cancel()
    statsTask = nil
    sharing = .off
    // Once the link has arrived, EOF releases the tunnel cleanly, even
    // when the login request is still in flight.
    let pendingConnection = connecting != nil && stackLogin == nil ? connection : nil
    stackLogin?.cancel()
    stackLogin = nil
    connection = nil
    if let pendingConnection, pendingConnection.isRunning { pendingConnection.terminate() }
    try? connectionInput?.fileHandleForWriting.close()
    connectionInput = nil
    if remoteVisible { dismissSettings() }
    stackBoard?.stop()
    stackBoard = nil
    remoteMail.close()
    stackPort = nil
    remoteMail = MailApproval()
    connectedHost = ""
    stackName = ""
    connecting = nil
    problem = nil
    retryHost = nil
    remoteVisible = false
    updateVisibility()
    window?.title = "Logios"
    if !stopping { refreshMachines() }
  }
}
