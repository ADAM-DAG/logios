import AppKit
import WebKit
import CryptoKit
import SwiftUI

@MainActor
final class Dashboard: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
  let companion: Companion
  private var child: Process?
  private var lifetime: Pipe?
  private var port: Int?
  private var window: NSWindow?
  private lazy var setup = ServerSetup(dashboard: self)
  private(set) var web: WKWebView?
  private var starting = false
  private var stopping = false
  private var connection: Process?
  private var connectionInput: Pipe?
  private var stackLogin: Task<URLRequest?, Never>?
  private(set) var stackView: WKWebView?
  private var stackPort: Int?
  private var installingSpeech = false
  weak var hub: MacHub?
  private var bar: DashboardBar?
  private var content: NSView?
  private var settingsView: NSView?
  var settingsVisible: Bool { settingsView != nil }
  // Native panes hide both documents. Keep the machine selection independent
  // so speech, pairing and sharing still operate on the selected dashboard.
  private(set) var remoteVisible = false
  private var activeView: WKWebView? { remoteVisible ? stackView : web }

  private func updateVisibility() {
    let covered = settingsVisible && hub?.pane.destination == nil
    web?.isHidden = covered || remoteVisible
    stackView?.isHidden = covered || !remoteVisible
    placeholder?.isHidden = settingsVisible || remoteVisible
  }

  func canInteract(with view: WKWebView) -> Bool {
    guard !stopping, let window, window.isVisible, !window.isMiniaturized else { return false }
    return view === activeView && view.window === window && !view.isHiddenOrHasHiddenAncestor
  }

  private weak var editingDashboard: WKWebView?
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
    app.addItem(withTitle: "About Logios", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Settings…", action: #selector(MacHub.settings), keyEquivalent: ",").target = hub
    app.addItem(.separator())
    app.addItem(withTitle: "Hide Logios", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Quit Logios", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.insertItem(withTitle: "Logios", action: nil, keyEquivalent: "", at: 0).submenu = app
    let file = NSMenu(title: "File")
    file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    file.addItem(.separator())
    file.addItem(withTitle: "Open Dashboard", action: #selector(MacHub.show), keyEquivalent: "0").target = hub
    file.addItem(withTitle: "Machines…", action: #selector(MacHub.machines), keyEquivalent: "").target = hub
    file.addItem(withTitle: "Set Up Logios…", action: #selector(MacHub.setup), keyEquivalent: "").target = hub
    main.insertItem(withTitle: "File", action: nil, keyEquivalent: "", at: 1).submenu = file
    let windows = NSMenu(title: "Window")
    windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windows.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    main.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = windows
    NSApp.windowsMenu = windows
    let help = NSMenu(title: "Help")
    help.addItem(withTitle: "Logios Guide", action: #selector(MacHub.guide), keyEquivalent: "?").target = hub
    help.addItem(withTitle: "Keyboard Shortcuts…", action: #selector(MacHub.shortcuts), keyEquivalent: "").target = hub
    main.addItem(withTitle: "Help", action: nil, keyEquivalent: "").submenu = help
    NSApp.helpMenu = help
  }

  static func present(_ window: NSWindow) {
    if window.isMiniaturized { window.deminiaturize(nil) }
    #if LOGIOS_TEST
    // Keep an ordered window for WebKit and the close/reopen checks, but
    // never composite test content over the user's desktop or take focus.
    window.alphaValue = 0
    window.ignoresMouseEvents = true
    window.collectionBehavior = [.transient, .ignoresCycle]
    window.orderBack(nil)
    #else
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
    let panel = DashboardWindow(contentRect: frame,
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
    let header = DashboardBar(self, frame: NSRect(x: 0,y: frame.height - 46,width: frame.width,height: 46))
    container.addSubview(header)
    bar = header
    let area = NSView(frame: NSRect(x: 0,y: 0,width: frame.width,height: frame.height - 46))
    area.autoresizingMask = [.width,.height]
    container.addSubview(area)
    content = area
    panel.center()
    #if !LOGIOS_TEST
    panel.setFrameAutosaveName("LogiosDashboard")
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
    host.autoresizingMask = [.width,.height]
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
      starting = false
      let config = WKWebViewConfiguration()
      #if LOGIOS_TEST
      // Keep the isolated dashboard running when its test window is occluded.
      MacTest.keepAnimating(config)
      #endif
      config.websiteDataStore = .nonPersistent()
      config.applicationNameForUserAgent = "LogiosMac/1 LogiosSettings/1"
      restoreCards(config, host: nil)
      config.userContentController.addScriptMessageHandler(
        setup, contentWorld: .page, name: "linuxSetup")
      let view = WKWebView(frame: .zero, configuration: config)
      view.underPageBackgroundColor = .black
      view.navigationDelegate = self
      view.uiDelegate = self
      view.allowsBackForwardNavigationGestures = true
      guard let content else { return }
      view.frame = content.bounds
      view.autoresizingMask = [.width, .height]
      content.addSubview(view, positioned: settingsVisible ? .above : .below, relativeTo: settingsView)
      web = view
      updateVisibility()
      objectWillChange.send()
      await localMail.open(view, link: link)
      guard child === helper, web === view, !stopping else { return }
      updateBar()
      if pending == nil { await openPreferredDashboard() }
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
  func windowDidResize(_ notification: Notification) { layoutSettings() }
  func windowWillClose(_ notification: Notification) {
    hub?.owner.bindings.cancel()
    hub?.owner.functionMonitor.endTest()
    setup.stopLogin()
  }

  func stop() {
    stopping = true
    setup.stopLogin()
    disconnectStack()
    web?.stopLoading()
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
    web?.removeFromSuperview()
    web = nil
    objectWillChange.send()
    pending = nil
    status(true)
    updateBar()
  }

  // Keep the dashboard and its session mounted. Native controls cover it, or
  // the existing web view occupies the detail area beside the same sidebar.
  func displaySettings(_ pane: MacPane) {
    guard let content, let hub else { return }
    if settingsVisible && hub.pane == pane { return }
    hub.pane = pane
    let opening = settingsView == nil
    if opening {
      let host = NSHostingView(rootView: MacSettings(hub: hub, keys: hub.owner.bindings, dashboard: self))
      host.sizingOptions = []
      host.frame = content.bounds
      host.autoresizingMask = [.width, .height]
      content.addSubview(host, positioned: .below, relativeTo: activeView)
      settingsView = host
    }
    layoutSettings()
    updateVisibility()
    window?.makeFirstResponder(pane.destination == nil ? settingsView : activeView)
    if opening { updateBar() }
  }

  private func layoutSettings() {
    guard let content, settingsVisible, hub?.pane.destination != nil, let view = activeView else { return }
    var area = content.bounds
    if area.width < MacSettings.compactWidth {
      area.size.height = max(0, area.height - MacSettings.pickerHeight)
    } else {
      area.origin.x += MacSettings.sidebarWidth
      area.size.width -= MacSettings.sidebarWidth
    }
    if view.frame != area { view.frame = area }
  }

  func openDashboardSettings(_ section: String) {
    guard let view = activeView else { return }
    editingDashboard = view
    let hash = section == "services" ? "#services" : "#services/" + section
    view.evaluateJavaScript("""
      if (location.hash !== '\(hash)') location.hash = '\(hash)'
      else window.dispatchEvent(new Event('logios:settings'))
      """)
  }

  func finishSettings() {
    if let view = editingDashboard, view === activeView {
      view.evaluateJavaScript("window.dispatchEvent(new Event('logios:done'))")
    }
    dismissSettings()
  }

  func dismissSettings() {
    editingDashboard = nil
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
    if web == nil && !starting { start() }
    navigateIfReady()
  }

  private func navigateIfReady() {
    guard let destination = pending, let web, !web.isLoading,
      let url = web.url, Self.isDashboard(url, port: port) else { return }
    pending = nil
    if destination == .setup {
      web.evaluateJavaScript("window.dispatchEvent(new Event('logios:setup'))")
    } else {
      web.evaluateJavaScript("location.hash = '#services/\(destination.rawValue)'")
    }
  }

  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    guard view === web else { return }
    placeholder?.removeFromSuperview()
    placeholder = nil
    navigateIfReady()
  }

  func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
    if view === web || view === stackView { view.reload() }
  }

  func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: any Error) {
    guard (error as NSError).code != NSURLErrorCancelled else { return }
    if view === stackView {
      let host = connectedHost
      disconnectStack()
      retryHost = host
      problem = "Dashboard unavailable. Check your connection."
    } else if view === web { failed() }
  }

  func updateBar() { bar?.update() }

  @objc func retry() {
    if let retryHost { connect(retryHost) }
  }

  func connectionFailed(_ stack: StackInstall) {
    guard !stopping, connection == nil else { return }
    retryHost = stack.host
    problem = stack.local ? "Check Docker and the local dashboard." :
      "Couldn’t open \(stack.label). Check SSH and the running dashboard."
  }

  func signIn() {
    selectStack(false)
    guard let child, child.isRunning, let port, let web else {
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
      await localMail.open(web, link: url)
      show()
    }
  }

  static func isDashboard(_ url: URL, port: Int?) -> Bool {
    port != nil && url.port == port && url.host == "127.0.0.1" && url.scheme == "http"
      && url.user == nil && url.password == nil
  }

  func acceptsSetup(_ message: WKScriptMessage) -> Bool {
    guard !stopping, child?.isRunning == true, message.webView === web,
      message.frameInfo.isMainFrame, let url = message.frameInfo.request.url,
      let current = web?.url
    else { return false }
    return Self.isDashboard(url, port: port) && Self.isDashboard(current, port: port)
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async
    -> WKNavigationActionPolicy
  {
    guard let url = action.request.url, child?.isRunning == true else { return .cancel }
    if action.shouldPerformDownload, canInteract(with: webView), Self.isMailDownload(url), action.targetFrame?.isMainFrame == true,
      Self.isDashboard(url, port: webView === web ? port : stackPort) { return .download }
    if webView === stackView {
      if Self.isDashboard(url, port: stackPort), action.targetFrame?.isMainFrame == true {
        return .allow
      }
      if canInteract(with: webView), action.navigationType == .linkActivated, ["https", "http"].contains(url.scheme),
        url.host != nil, url.user == nil, url.password == nil, !Self.isDashboard(url, port: port),
        !Self.isDashboard(url, port: stackPort), url.fragment?.contains("ticket=") != true
      { NSWorkspace.shared.open(url) }
      return .cancel
    }
    guard webView === web else { return .cancel }
    if Self.isDashboard(url, port: port) && action.targetFrame?.isMainFrame == true {
      return .allow
    }
    if canInteract(with: webView), action.navigationType == .linkActivated || action.targetFrame == nil,
      ["https", "http"].contains(url.scheme), url.host != nil, url.user == nil,
      url.password == nil, !Self.isDashboard(url, port: port)
    {
      NSWorkspace.shared.open(url)
    }
    return .cancel
  }

  func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse) async
    -> WKNavigationResponsePolicy
  {
    guard let url = response.response.url, response.isForMainFrame,
      view === web || view === stackView,
      Self.isDashboard(url, port: view === web ? port : stackPort)
    else { return response.isForMainFrame ? .cancel : .allow }
    if Self.isMailDownload(url) {
      guard canInteract(with: view) else { return .cancel }
      guard let http = response.response as? HTTPURLResponse, http.statusCode == 200,
        http.value(forHTTPHeaderField: "Content-Disposition")?.hasPrefix("attachment;") == true
      else {
        let alert = NSAlert()
        alert.messageText = "Couldn’t download the attachment"
        alert.informativeText = "Refresh Mail and check that the message is still available."
        if let window { alert.beginSheetModal(for: window, completionHandler: nil) }
        return .cancel
      }
      return .download
    }
    return .allow
  }

  static func isMailDownload(_ url: URL) -> Bool {
    url.path.hasPrefix("/api/mail/files/") || url.path.hasPrefix("/api/history/files/") ||
      (url.path.hasPrefix("/api/mail/content/") &&
       URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains(where: { $0.name == "file" }) == true)
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo
  ) async -> Bool {
    guard canInteract(with: webView) else { return false }
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "Continue")
    alert.addButton(withTitle: "Cancel")
    return alert.runModal() == .alertFirstButtonReturn
  }

  // Seed the two layout lists before React mounts, without a synchronous
  // round trip at startup or a privileged script handler on server pages.
  private func restoreCards(_ config: WKWebViewConfiguration, host: String?) {
    guard let defaults = hub?.owner.prefs else { return }
    let initial = DashboardCards.initial(host: host, defaults: defaults)
    config.userContentController.addUserScript(WKUserScript(
      source: "window.logiosHomeCards = \(initial);",
      injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
    defaultText: String?, initiatedByFrame frame: WKFrameInfo
  ) async -> String? {
    guard let input = defaultText, canInteract(with: webView), frame.isMainFrame,
      let url = frame.request.url, let current = webView.url
    else { return nil }
    let remote = webView === stackView
    let expected = remote ? stackPort : port
    guard Self.isDashboard(url, port: expected), Self.isDashboard(current, port: expected) else { return nil }
    if prompt == "Logios Home cards", let defaults = hub?.owner.prefs {
      return DashboardCards.save(input, host: remote ? connectedHost : nil, defaults: defaults)
        ? "ok" : nil
    }
    // A dashboard can only announce its own visible section or reveal a Mac
    // editor. It never gets a shortcut, host, permission or a settings setter.
    if prompt == "Logios Settings" {
      if input == "closed" {
        if editingDashboard === webView { dismissSettings() }
      } else if let section = MacPane.allCases.first(where: { $0.destination == input }) {
        editingDashboard = webView
        displaySettings(section)
      } else if input == "hermes", remote, !connectedHost.isEmpty {
        displaySettings(.hermes)
      } else if input == "dictation" || input == "machines" {
        displaySettings(input == "dictation" ? .dictation : .machines)
      } else { return nil }
      return "ok"
    }
    if prompt == "Logios Dictation", remote, !connectedHost.isEmpty, let board = stackPort,
      let stack = try? StackInstall(request: ["target": "ssh", "starter": "no"], value: connectedHost) {
      // Only the active SSH tunnel chooses the destination. The page cannot
      // supply a host, profile, port, executable or arbitrary installer action.
      if input == "status" { return installingSpeech ? "busy" : "idle" }
      guard input == "install", !installingSpeech else { return nil }
      #if !LOGIOS_TEST
      let alert = NSAlert()
      alert.messageText = "Set up dictation on \(stack.label)?"
      alert.informativeText = "Download Whisper and its speech model over SSH, then restart the dashboard if needed. This ends direct ChatGPT sessions. Other services keep running."
      alert.addButton(withTitle: "Cancel")
      alert.addButton(withTitle: "Set up dictation")
      guard alert.runModal() == .alertSecondButtonReturn, !stopping, stackView === webView,
        !webView.isHidden, connection?.isRunning == true else { return nil }
      #endif
      installingSpeech = true
      let home = companion.home
      let archive = companion.executable.deletingLastPathComponent()
        .deletingLastPathComponent().appendingPathComponent("Resources/Logios-Setup.zip")
      Task {
        let result = await Task.detached {
          try? stack.run(action: "addDictation", archive: archive, home: home, dashboardPort: board)
        }.value
        installingSpeech = false
        guard !stopping, stackView === webView else { return }
        let state = result?["state"] ?? "error"
        _ = try? await webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('logios:dictation',{detail:'\(state)'}))")
      }
      return "busy"
    }
    guard prompt == "Logios Mail" else { return nil }
    let approval = remote ? remoteMail : localMail
    return approval.confirm(input, machine: remote ? stackName : "This Mac")
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo
  ) async -> [URL]? {
    guard canInteract(with: webView) else { return nil }
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = false
    return panel.runModal() == .OK ? panel.urls : nil
  }
}

extension Dashboard {
  func openPreferredDashboard() async {
    let host = ServerSetup.startupHost(companion.home)
    guard !host.isEmpty, connection == nil, !stopping else { return }
    guard let stack = try? StackInstall(request: ["target": "ssh", "starter": "no"], value: host) else { return }
    do {
      try await openStack(stack, archive: archive)
    } catch is CancellationError {
      return
    } catch {
      connectionFailed(stack)
    }
  }

  func openStack(_ stack: StackInstall, archive: URL, section: String? = nil) async throws {
    guard !stopping, let container = content, web != nil else {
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
      let board = link.port, (1024...65535).contains(board), board != port else {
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
    // Never install the Mac message handler in a server-controlled document.
    let config = WKWebViewConfiguration()
    #if LOGIOS_TEST
    MacTest.keepAnimating(config)
    #endif
    config.applicationNameForUserAgent = (stack.local ? "" : "LogiosServer/1 ") + "LogiosSettings/1"
    config.websiteDataStore = .nonPersistent()
    restoreCards(config, host: stack.host)
    let view = WKWebView(frame: .zero, configuration: config)
    var destination = link
    if let section, ["models", "speech"].contains(section), var parts = URLComponents(url: link, resolvingAgainstBaseURL: false),
      let ticket = parts.fragment {
      parts.fragment = ticket + "&" + section
      destination = parts.url ?? link
    }
    let session = MailApproval()
    let login = Task { await session.prepare(view, link: destination) }
    stackLogin = login
    let request = await login.value
    guard connection === process, !stopping else { throw CancellationError() }
    stackLogin = nil
    guard process.isRunning, let request else {
      disconnectStack()
      throw AppFailure.generationFailed
    }
    remoteMail = session
    stackPort = board
    stackName = stack.label
    connectedHost = stack.local ? "" : stack.host
    stackView = view
    view.navigationDelegate = self
    view.uiDelegate = self
    view.frame = container.bounds
    view.autoresizingMask = [.width, .height]
    view.underPageBackgroundColor = .black
    container.addSubview(view)
    connecting = nil
    selectStack(true)
    refreshMachines()
    view.load(request)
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
    case off = "Off", starting = "Connecting…", active = "Sharing", retrying = "Retrying…", stopping = "Stopping…"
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
    if enabled { startSharing(); return }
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
      machines.sharing.contains(stackName) else { return }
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
    guard let stackView else {
      if !remote, connecting != nil { disconnectStack() }
      return
    }
    remoteVisible = remote
    updateVisibility()
    window?.title = remote ? "Logios · " + stackName : "Logios · This Mac"
    window?.makeFirstResponder(remote ? stackView : web)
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
    stackView?.stopLoading()
    stackView?.removeFromSuperview()
    stackView = nil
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

extension Dashboard: WKDownloadDelegate {
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String) async -> URL?
  {
    guard let view = download.webView, canInteract(with: view),
      let url = response.url, Self.isMailDownload(url),
      Self.isDashboard(url, port: view === web ? port : stackPort),
      let http = response as? HTTPURLResponse, http.statusCode == 200,
      http.value(forHTTPHeaderField: "Content-Disposition")?.hasPrefix("attachment;") == true
    else { return nil }
    #if LOGIOS_TEST
    guard url.path == "/api/mail/files/fixture/0", suggestedFilename == "Fixture.txt" else { return nil }
    return companion.home.appendingPathComponent("download-check.txt")
    #else
    let save = NSSavePanel()
    save.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
    save.isExtensionHidden = false
    return save.runModal() == .OK ? save.url : nil
    #endif
  }

  func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
    guard let window, let view = download.webView, canInteract(with: view),
      (error as NSError).code != NSURLErrorCancelled else { return }
    let alert = NSAlert()
    alert.messageText = "Couldn’t save the attachment"
    alert.informativeText = "Choose a new file name and check your connection."
    alert.beginSheetModal(for: window)
  }
}
