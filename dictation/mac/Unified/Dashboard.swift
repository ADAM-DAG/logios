import AppKit
import WebKit
import CryptoKit

@MainActor
final class Dashboard: NSObject, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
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
  private(set) var stackView: WKWebView?
  private var stackPort: Int?
  private var installingSpeech = false
  private var switcher: NSView?
  private var targets: [MachineButton] = []
  private var stackName = ""
  private var localMail = MailApproval()
  private var statsTask: Task<Void, Never>?
  private var remoteMail = MailApproval()
  private(set) var connectedHost = ""
  private var machineLabel: NSTextField?

  init(_ companion: Companion) { self.companion = companion }

  static func installMenus(_ main: NSMenu) {
    let app = NSMenu(title: "Logios")
    app.addItem(withTitle: "About Logios", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    app.addItem(.separator())
    app.addItem(withTitle: "Hide Logios", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    app.addItem(withTitle: "Quit Logios", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    main.insertItem(withTitle: "Logios", action: nil, keyEquivalent: "", at: 0).submenu = app
    let file = NSMenu(title: "File")
    file.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    main.insertItem(withTitle: "File", action: nil, keyEquivalent: "", at: 1).submenu = file
    let windows = NSMenu(title: "Window")
    windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    windows.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    main.addItem(withTitle: "Window", action: nil, keyEquivalent: "").submenu = windows
    NSApp.windowsMenu = windows
  }

  func show() {
    if let window {
      #if LOGIOS_TEST
        // WebKit throttles invisible documents. Keep the fixture window
        // non-interactive and leave the user's current app focused.
        window.ignoresMouseEvents = true
        window.alphaValue = 0.01
        window.orderFrontRegardless()
      #else
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
      #endif
      return
    }
    guard !starting else { return }
    starting = true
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
      config.websiteDataStore = .nonPersistent()
      config.applicationNameForUserAgent = "LogiosMac/1"
      config.userContentController.addScriptMessageHandler(
        setup, contentWorld: .page, name: "linuxSetup")
      let view = WKWebView(frame: .zero, configuration: config)
      view.underPageBackgroundColor = .black
      view.navigationDelegate = self
      view.uiDelegate = self
      view.allowsBackForwardNavigationGestures = true
      let frame = NSRect(x: 0, y: 0, width: 1100, height: 760)
      let panel = NSWindow(
        contentRect: frame,
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
      panel.backgroundColor = .black
      panel.title = "Logios"
      panel.appearance = NSAppearance(named: .darkAqua)
      panel.minSize = NSSize(width: 390, height: 420)
      panel.isReleasedWhenClosed = false
      panel.delegate = self
      guard let container = panel.contentView else { return }
      view.frame = container.bounds
      view.autoresizingMask = [.width, .height]
      container.addSubview(view)
      panel.center()
      web = view
      window = panel
      await localMail.open(view, link: link)
      show()
      await openPreferredDashboard()
    }
  }

  func windowWillClose(_ notification: Notification) {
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
    child = nil
    starting = false
    port = nil
    try? lifetime?.fileHandleForWriting.close()
    lifetime = nil
    window?.close()
    window = nil
    web = nil
    #if LOGIOS_TEST
      fatalError("Dashboard startup failed")
    #else
      let alert = NSAlert()
      alert.messageText = "The Logios dashboard stopped"
      alert.informativeText =
        "Close any other Logios dashboard using this profile. Choose Open Dashboard in the menu bar to try again."
      alert.runModal()
    #endif
  }

  func showSetup() {
    show()
    selectStack(false)
    guard let web, let url = web.url, Self.isDashboard(url, port: port) else { return }
    web.evaluateJavaScript("window.dispatchEvent(new Event('logios:setup'))")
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
    if action.shouldPerformDownload, Self.isMailDownload(url), action.targetFrame?.isMainFrame == true,
      Self.isDashboard(url, port: webView === web ? port : stackPort) { return .download }
    if webView === stackView {
      if Self.isDashboard(url, port: stackPort), action.targetFrame?.isMainFrame == true {
        return .allow
      }
      if action.navigationType == .linkActivated, ["https", "http"].contains(url.scheme),
        url.host != nil, url.user == nil, url.password == nil, !Self.isDashboard(url, port: port),
        !Self.isDashboard(url, port: stackPort), url.fragment?.contains("ticket=") != true
      { NSWorkspace.shared.open(url) }
      return .cancel
    }
    guard webView === web else { return .cancel }
    if Self.isDashboard(url, port: port) && action.targetFrame?.isMainFrame == true {
      return .allow
    }
    if action.navigationType == .linkActivated || action.targetFrame == nil,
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
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "Continue")
    alert.addButton(withTitle: "Cancel")
    return alert.runModal() == .alertFirstButtonReturn
  }

  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
    defaultText: String?, initiatedByFrame frame: WKFrameInfo
  ) async -> String? {
    guard let input = defaultText, !stopping, frame.isMainFrame,
      let window, window.isVisible, !webView.isHidden, let url = frame.request.url,
      let current = webView.url, webView === web || webView === stackView
    else { return nil }
    let remote = webView === stackView
    let expected = remote ? stackPort : port
    guard Self.isDashboard(url, port: expected), Self.isDashboard(current, port: expected) else { return nil }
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
    let archive = companion.executable.deletingLastPathComponent()
      .deletingLastPathComponent().appendingPathComponent("Resources/Logios-Setup.zip")
    window?.title = "Logios · Connecting to \(host)…"
    do {
      let stack = try StackInstall(request: ["target": "ssh", "starter": "no"], value: host)
      try await openStack(stack, archive: archive)
    } catch {
      guard !stopping, connection == nil, let window else { return }
      window.title = "Logios"
      #if !LOGIOS_TEST
      let alert = NSAlert()
      alert.messageText = "Couldn’t open \(host)"
      alert.informativeText = "You’re on this Mac. Check SSH and reconnect or change your startup dashboard in Settings → Machines."
      _ = await alert.beginSheetModal(for: window)
      #endif
    }
  }

  func openStack(_ stack: StackInstall, archive: URL, section: String? = nil) async throws {
    guard !stopping, let container = window?.contentView, let web else {
      throw AppFailure.generationFailed
    }
    if connection != nil { disconnectStack() }
    let process = try stack.process(action: "openStack", archive: archive, home: companion.home)
    let input = Pipe()
    let output = Pipe()
    process.standardInput = input
    process.standardOutput = output
    try process.run()
    connection = process
    connectionInput = input
    let link = await Task.detached { try? Companion.dashboardLink(output) }.value
    guard connection === process, process.isRunning, !stopping, let link,
      let board = link.port, (1024...65535).contains(board), board != port else {
      if connection === process { disconnectStack() }
      throw AppFailure.generationFailed
    }
    process.terminationHandler = { [weak self] ended in
      Task { @MainActor in
        guard let self, self.connection === ended else { return }
        self.disconnectStack()
        #if !LOGIOS_TEST
        if let window = self.window, window.isVisible {
          let alert = NSAlert()
          alert.messageText = "Dashboard disconnected"
          alert.informativeText = "Check your network and reconnect from Settings → Machines."
          alert.beginSheetModal(for: window)
        }
        #endif
      }
    }
    // Never install the Mac message handler in a server-controlled document.
    let config = WKWebViewConfiguration()
    if !stack.local { config.applicationNameForUserAgent = "LogiosServer/1" }
    config.websiteDataStore = .nonPersistent()
    let view = WKWebView(frame: .zero, configuration: config)
    stackPort = board
    stackName = stack.label
    connectedHost = stack.local ? "" : stack.host
    stackView = view
    view.navigationDelegate = self
    view.uiDelegate = self
    let frame = NSRect(x: 0, y: 0, width: container.bounds.width, height: container.bounds.height - 44)
    web.frame = frame
    view.frame = frame
    view.autoresizingMask = [.width, .height]
    container.addSubview(view)
    let header = MachineBar(frame: NSRect(x: 0, y: frame.height, width: frame.width, height: 44))
    header.autoresizingMask = [.width, .minYMargin]
    let machine = NSTextField(labelWithString: "")
    machine.font = .systemFont(ofSize: 13, weight: .medium)
    machine.textColor = .secondaryLabelColor
    machine.lineBreakMode = .byTruncatingMiddle
    machine.frame = NSRect(x: 18, y: 13, width: max(0, frame.width - 411), height: 18)
    machine.autoresizingMask = [.width]
    header.addSubview(machine)
    machineLabel = machine
    for (i, label) in ["Manage on Mac", "Back to server", "Disconnect"].enumerated() {
      let button = MachineButton(title: label, target: self, action: #selector(switchStack(_:)))
      button.tag = i
      button.isBordered = false
      button.setAccessibilityLabel(label)
      button.toolTip = i == 2 ? "Close the connection. Services keep running." : label
      button.frame = NSRect(x: frame.width - (i == 2 ? 112 : 268), y: 6, width: i == 2 ? 100 : 154, height: 32)
      button.autoresizingMask = [.minXMargin]
      header.addSubview(button)
      targets.append(button)
    }
    let stats = MachineButton(title: "Share Mac stats", target: self, action: #selector(toggleStats(_:)))
    stats.tag = 3
    stats.isBordered = false
    stats.frame = NSRect(x: frame.width - 388, y: 6, width: 120, height: 32)
    stats.autoresizingMask = [.minXMargin]
    header.addSubview(stats)
    container.addSubview(header)
    switcher = header
    selectStack(true)
    web.evaluateJavaScript("window.dispatchEvent(new Event('logios:machines'))")
    var destination = link
    if let section, ["models", "speech"].contains(section), var parts = URLComponents(url: link, resolvingAgainstBaseURL: false),
      let ticket = parts.fragment {
      parts.fragment = ticket + "&" + section
      destination = parts.url ?? link
    }
    remoteMail = MailApproval()
    await remoteMail.open(view, link: destination)
  }

  @objc private func toggleStats(_ sender: NSButton) {
    guard let connection, connection.isRunning else { return }
    let remote = remoteMail
    if let statsTask {
      statsTask.cancel()
      self.statsTask = nil
      sender.title = "Share Mac stats"
      sender.isEnabled = false
      Task {
        await statsTask.value
        if connection.isRunning { await remote.revokeStats() }
        sender.isEnabled = true
      }
      return
    }
    #if !LOGIOS_TEST
    let alert = NSAlert()
    alert.messageText = "Share Mac stats with " + stackName + "?"
    alert.informativeText = "Share CPU, memory, disk, load and uptime every 10 seconds for this connection. Stop sharing from this bar. Chat access is separate."
    alert.addButton(withTitle: "Cancel")
    alert.addButton(withTitle: "Share")
    guard alert.runModal() == .alertSecondButtonReturn, self.connection === connection else { return }
    #endif
    sender.title = "Connecting…"
    statsTask = Task { [weak self] in
      while let self, self.connection === connection, connection.isRunning, !Task.isCancelled {
        do {
          try await remote.report(from: self.localMail)
          if !Task.isCancelled { sender.title = "Stop sharing" }
        } catch {
          if !Task.isCancelled {
            sender.title = "Stats offline"
            sender.toolTip = "Check that the server dashboard is updated. Click to stop retrying."
          }
        }
        try? await Task.sleep(for: .seconds(10))
      }
    }
  }

  @objc private func switchStack(_ sender: NSButton) {
    if sender.tag == 2 { disconnectStack() } else { selectStack(sender.tag == 1) }
  }

  func selectStack(_ remote: Bool) {
    guard let stackView else { return }
    let localDocker = connectedHost.isEmpty
    let label = remote ? (localDocker ? stackName : "Server · " + stackName) : "This Mac"
    machineLabel?.stringValue = label
    machineLabel?.toolTip = label
    for button in targets where button.tag != 2 {
      button.isHidden = button.tag != (remote ? 0 : 1)
      let title = localDocker
        ? (remote ? "Back to Mac" : "Back to Docker")
        : (remote ? "Manage on Mac" : "Back to server")
      button.title = title
      button.toolTip = title
      button.setAccessibilityLabel(title)
    }
    stackView.isHidden = !remote
    web?.isHidden = remote
    window?.title = remote ? "Logios · " + stackName : "Logios · This Mac"
    window?.makeFirstResponder(remote ? stackView : web)
  }

  @objc func disconnectStack() {
    statsTask?.cancel()
    statsTask = nil
    connection = nil
    try? connectionInput?.fileHandleForWriting.close()
    connectionInput = nil
    stackView?.stopLoading()
    stackView?.removeFromSuperview()
    stackView = nil
    stackPort = nil
    remoteMail = MailApproval()
    connectedHost = ""
    machineLabel = nil
    if !stopping { web?.evaluateJavaScript("window.dispatchEvent(new Event('logios:machines'))") }
    targets.removeAll()
    switcher?.removeFromSuperview()
    switcher = nil
    if let container = window?.contentView { web?.frame = container.bounds }
    web?.isHidden = false
    window?.title = "Logios"
  }
}

// Native controls stay above both documents, including a server's own web content.
private final class MachineBar: NSView {
  override func draw(_ dirtyRect: NSRect) {
    NSColor.black.setFill()
    bounds.fill()
    NSColor(white: 0.14, alpha: 1).setFill()
    NSRect(x: 0, y: 0, width: bounds.width, height: 1).fill()
  }
}

private final class MachineButton: NSButton {
  override func draw(_ dirtyRect: NSRect) {
    if state == .on || isHighlighted {
      NSColor(white: isHighlighted ? 0.18 : 0.11, alpha: 1).setFill()
      NSBezierPath(roundedRect: bounds, xRadius: 8, yRadius: 8).fill()
    }
    let ink = NSColor(white: state == .on ? 1 : 0.72, alpha: 1)
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingMiddle
    let label = NSAttributedString(string: title, attributes: [
      .font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: ink, .paragraphStyle: style,
    ])
    let width = min(ceil(label.size().width), bounds.width - (tag >= 2 ? 10 : 36))
    let start = (bounds.width - width + (tag >= 2 ? 0 : 20)) / 2
    if tag < 2, let image = NSImage(systemSymbolName: tag == 0 ? "laptopcomputer" : "server.rack",
      accessibilityDescription: nil)?.withSymbolConfiguration(.init(paletteColors: [ink])) {
      image.draw(in: NSRect(x: start - 21, y: 9, width: 15, height: 14))
    }
    label.draw(in: NSRect(x: start, y: 8, width: width, height: 16))
  }
}

extension Dashboard: WKDownloadDelegate {
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String) async -> URL?
  {
    guard let url = response.url, Self.isMailDownload(url),
      Self.isDashboard(url, port: port) || Self.isDashboard(url, port: stackPort),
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
    guard let window, (error as NSError).code != NSURLErrorCancelled else { return }
    let alert = NSAlert()
    alert.messageText = "Couldn’t save the attachment"
    alert.informativeText = "Choose a new file name and check your connection."
    alert.beginSheetModal(for: window)
  }
}
