import AppKit
import WebKit

@MainActor
final class Dashboard: NSObject, WKNavigationDelegate, WKUIDelegate {
  let companion: Companion
  private var child: Process?
  private var lifetime: Pipe?
  private var port: Int?
  private var window: NSWindow?
  private(set) var web: WKWebView?
  private var starting = false
  private var stopping = false

  init(_ companion: Companion) { self.companion = companion }

  func show() {
    if let window {
      #if LOGIOS_TEST
        // WebKit throttles invisible documents. Keep the fixture window
        // non-interactive and leave the user's current app focused.
        window.ignoresMouseEvents = true
        window.alphaValue = 0.01
        window.orderFrontRegardless()
      #else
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
        ServerSetup(dashboard: self), contentWorld: .page, name: "linuxSetup")
      let view = WKWebView(frame: .zero, configuration: config)
      view.navigationDelegate = self
      view.uiDelegate = self
      view.allowsBackForwardNavigationGestures = true
      let frame = NSRect(x: 0, y: 0, width: 1100, height: 760)
      let panel = NSWindow(
        contentRect: frame,
        styleMask: [.titled, .closable, .miniaturizable, .resizable],
        backing: .buffered, defer: false)
      panel.title = "Logios"
      panel.appearance = NSAppearance(named: .darkAqua)
      panel.minSize = NSSize(width: 390, height: 420)
      panel.isReleasedWhenClosed = false
      panel.contentView = view
      panel.center()
      web = view
      window = panel
      view.load(URLRequest(url: link))
      show()
    }
  }

  func stop() {
    stopping = true
    web?.stopLoading()
    try? lifetime?.fileHandleForWriting.close()
    if let child, child.isRunning { child.terminate() }
  }

  private func failed() {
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

  func signIn() {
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
      web.load(URLRequest(url: url))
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
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo
  ) async -> [URL]? {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = false
    return panel.runModal() == .OK ? panel.urls : nil
  }
}
