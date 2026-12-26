import AppKit
import WebKit

// The browser never receives the helper's pairing secret, a local path or a shell.
@MainActor
final class ServerSetup: NSObject, WKScriptMessageHandlerWithReply {
  weak var dashboard: Dashboard?
  private var busy = false

  init(dashboard: Dashboard) { self.dashboard = dashboard }

  private static func addresses() -> [String] {
    var head: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&head) == 0, let head else { return [] }
    defer { freeifaddrs(head) }
    var result: [String] = []
    for node in sequence(first: head, next: { $0.pointee.ifa_next }) {
      let item = node.pointee
      guard let address = item.ifa_addr, address.pointee.sa_family == AF_INET,
        String(cString: item.ifa_name).hasPrefix("en")
      else { continue }
      var buffer = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      if getnameinfo(address, socklen_t(address.pointee.sa_len), &buffer, socklen_t(buffer.count),
        nil, 0, NI_NUMERICHOST) == 0 {
        let ip = String(decoding: buffer.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }, as: UTF8.self)
        if ip.wholeMatch(of: #/(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.).+/#) != nil {
          result.append(ip)
        }
      }
    }
    return result
  }

  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) async -> (Any?, String?) {
    do { return (try await handle(message), nil) }
    catch { return (nil, "Server setup failed") }
  }

  private func handle(_ message: WKScriptMessage) async throws -> Any? {
    guard let dashboard, dashboard.acceptsSetup(message), !busy,
      let request = message.body as? [String: String], let action = request["action"],
      var value = request["value"]
    else { throw AppFailure.generationFailed }
    busy = true
    defer { busy = false }
    var output: URL?
    #if !LOGIOS_TEST
    let cancelled = ["error": "Cancelled."]
    #endif
    switch action {
    case "installer":
      #if LOGIOS_TEST
      let parent = dashboard.companion.home
      #else
      let picker = NSOpenPanel()
      picker.canChooseFiles = false
      picker.canChooseDirectories = true
      picker.canCreateDirectories = true
      picker.allowsMultipleSelection = false
      picker.message = "Choose where to create a new Logios Setup folder on this Mac."
      picker.prompt = "Save Here"
      guard picker.runModal() == .OK, let parent = picker.url else { return cancelled }
      #endif
      guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
      let archive = dashboard.companion.executable.deletingLastPathComponent()
        .deletingLastPathComponent().appendingPathComponent("Resources/Logios-Setup.zip")
      let folder = parent.appendingPathComponent("Logios Setup", isDirectory: true)
      let files = FileManager.default
      do {
        try files.createDirectory(
          at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
      } catch {
        return ["error": "Choose a writable location without an existing Logios Setup folder."]
      }
      let extract = Process()
      extract.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
      extract.arguments = ["-x", "-k", archive.path, folder.path]
      extract.standardError = FileHandle.nullDevice
      try extract.run()
      extract.waitUntilExit()
      guard extract.terminationStatus == 0,
        files.fileExists(atPath: folder.appendingPathComponent("logios.py").path)
      else { return ["error": "Extraction failed. Use the manual steps in a fresh folder."] }
      #if !LOGIOS_TEST
      NSWorkspace.shared.activateFileViewerSelecting([folder])
      #endif
      return ["saved": "yes"]
    case "export":
      #if LOGIOS_TEST
      output = dashboard.companion.home.appendingPathComponent("logios-pair.py")
      value = "192.168.1.25"
      #else
      let addresses = Self.addresses()
      guard let first = addresses.first else {
        return ["error": "Connect this Mac to a private Wi-Fi or Ethernet network first."]
      }
      let panel = NSSavePanel()
      panel.title = "Save the Linux pairing helper"
      panel.nameFieldStringValue = "logios-pair.py"
      panel.message = "Use a trusted USB drive. Keep this file private. It expires in 30 minutes."
      let networks = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 220, height: 28))
      networks.addItems(withTitles: addresses)
      if addresses.count > 1 { panel.accessoryView = networks }
      guard panel.runModal() == .OK, let url = panel.url else { return cancelled }
      guard url.lastPathComponent == "logios-pair.py", !FileManager.default.fileExists(atPath: url.path)
      else { return ["error": "Choose an empty folder and keep the filename logios-pair.py."] }
      output = url
      value = networks.titleOfSelectedItem ?? first
      #endif
    case "check", "pair":
      #if LOGIOS_TEST
      // Never open a confirmation or contact a real SSH server in WebKit tests.
      guard action == "check", value == "workshop" else { throw AppFailure.generationFailed }
      return ["host": value, "issue": "trust"]
      #else
      let alert = NSAlert()
      if action == "check" {
        guard value.count <= 255,
          value.wholeMatch(of: #/(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*/#) != nil
        else { throw AppFailure.generationFailed }
        alert.messageText = "Check \(value) over SSH?"
        alert.informativeText = "Run a read-only Linux hardware and software check using your SSH configuration."
      } else {
        guard value.wholeMatch(of: #/[0-9]{6}/#) != nil else { throw AppFailure.generationFailed }
        alert.messageText = "Pair using code \(value)?"
        alert.informativeText = "Confirm the code on the laptop. This grants ongoing SSH access and runs a read-only system check."
      }
      alert.addButton(withTitle: "Continue")
      alert.addButton(withTitle: "Cancel")
      guard alert.runModal() == .alertFirstButtonReturn else { return cancelled }
      #endif
    default: throw AppFailure.generationFailed
    }
    guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
    let input = try JSONSerialization.data(withJSONObject: ["action": action, "value": value])
    let data = try await dashboard.companion.run("server-setup", input: input)
    guard var result = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw AppFailure.generationFailed }
    if let output {
      guard let script = result.removeValue(forKey: "script") as? String
      else { throw AppFailure.generationFailed }
      try Data(script.utf8).write(to: output, options: .withoutOverwriting)
    }
    return result
  }
}
