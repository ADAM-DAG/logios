import AppKit
import WebKit

// The browser never receives the helper's pairing secret, a local path or a shell.
@MainActor
final class ServerSetup: NSObject, WKScriptMessageHandlerWithReply {
  weak var dashboard: Dashboard?
  private var busy = false
  private var approvedPlan: StackInstall?
  private var dashboardUpgrade: StackInstall?
  private var resumable: StackInstall?
  private var hermesHost: String?
  private var login: HermesLogin?

  func stopLogin() {
    login?.stop()
    login = nil
  }

  init(dashboard: Dashboard) { self.dashboard = dashboard }

  // Store only an explicitly approved SSH alias. No sign-in link survives a launch.
  static func startupHost(_ home: URL) -> String {
    guard let data = try? Data(contentsOf: home.appendingPathComponent("startup-host.json")),
      data.count < 1024, let host = try? JSONDecoder().decode(String.self, from: data),
      StackInstall.validHost(host) else { return "" }
    return host
  }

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
    let archive = dashboard.companion.executable.deletingLastPathComponent()
      .deletingLastPathComponent().appendingPathComponent("Resources/Logios-Setup.zip")
    let saved = dashboard.companion.home.appendingPathComponent("dashboard-hosts.json")
    func hosts() -> [String] {
      guard let data = try? Data(contentsOf: saved), data.count <= 8192,
        let values = try? JSONDecoder().decode([String].self, from: data) else { return [] }
      return values.filter(StackInstall.validHost)
    }
    func saveHosts(_ values: [String]) throws {
      try JSONEncoder().encode(Array(values.prefix(8))).write(to: saved, options: .atomic)
    }
    let startup = dashboard.companion.home.appendingPathComponent("startup-host.json")
    let preferred = Self.startupHost(dashboard.companion.home)
    func setStartup(_ host: String) throws {
      try JSONEncoder().encode(host).write(to: startup, options: .atomic)
    }
    switch action {
    case "listStacks":
      return ["hosts": hosts(), "startup": preferred, "connected": dashboard.connectedHost]
    case "startOnMac":
      try setStartup("")
      return ["hosts": hosts(), "startup": ""]
    case "forgetStack":
      guard StackInstall.validHost(value) else { throw AppFailure.generationFailed }
      if preferred == value { try setStartup("") }
      try saveHosts(hosts().filter { $0 != value })
      return ["hosts": hosts(), "startup": preferred == value ? "" : preferred]
    case "hermesStart":
      guard let provider = request["provider"], HermesLogin.domains[provider] != nil,
        value == hermesHost else {
        return ["error": "Check the Hermes installation on this server first."]
      }
      #if !LOGIOS_TEST
      let alert = NSAlert()
      alert.messageText = "Sign in to Hermes on \(value)?"
      alert.informativeText = "Only continue if you trust this server. Hermes will store your \(provider) credentials there after browser approval. Choose a model in Logios to restart Hermes."
      alert.addButton(withTitle: "Continue")
      alert.addButton(withTitle: "Cancel")
      guard alert.runModal() == .alertFirstButtonReturn else { return cancelled }
      guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
      #endif
      stopLogin()
      let session = try HermesLogin(host: value, provider: provider, archive: archive, home: dashboard.companion.home)
      login = session
      return session.response
    case "hermesStatus", "hermesCancel", "hermesSave":
      guard let login, request["session"] == login.id, request["provider"] == login.provider,
        login.host == value else { return ["error": "Sign-in ended. Request a new code."] }
      if action == "hermesCancel" { stopLogin(); return [:] as [String: String] }
      if action == "hermesSave" { try login.save(request["choice"] ?? "") }
      return login.response
    case "hermesProvider":
      guard let provider = request["provider"], value == hermesHost else {
        return ["error": "Check the Hermes installation on this server first."]
      }
      let command = try StackInstall.hermesCommand(host: value, provider: provider, archive: archive)
      #if LOGIOS_TEST
      guard value == "lab", command.contains("'--ssh' 'lab' '--provider' '\(provider)'")
      else { throw AppFailure.generationFailed }
      #else
      let alert = NSAlert()
      alert.messageText = "Open Hermes on \(value)?"
      alert.informativeText = "Use Terminal over SSH to choose a model (\(provider)). Only continue if you trust this server to store your provider credentials. You’ll be asked before restarting Hermes."
      alert.addButton(withTitle: "Cancel")
      alert.addButton(withTitle: "Open Terminal")
      guard alert.runModal() == .alertSecondButtonReturn else { return cancelled }
      guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
      let files = FileManager.default
      let dir = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      try files.createDirectory(at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
      let file = dir.appendingPathComponent("Set up Hermes.command")
      guard files.createFile(atPath: file.path, contents: Data(command.utf8), attributes: [.posixPermissions: 0o700])
      else { throw AppFailure.generationFailed }
      let terminal = URL(fileURLWithPath: "/System/Applications/Utilities/Terminal.app")
      _ = try await NSWorkspace.shared.open([file], withApplicationAt: terminal, configuration: .init())
      #endif
      return ["state": "opened"]
    case "aiPlan", "aiInstall", "aiUpdate", "aiResume", "aiStatus", "openStack":
      let install = try StackInstall(request: request, value: value)
      let onLaunch = !install.local && request["startup"] == "yes"
      let upgrade = dashboardUpgrade
      dashboardUpgrade = nil
      guard action != "aiUpdate" || (install == upgrade && install.profiles.isEmpty && !install.local)
      else { return ["error": "Check the dashboard installation again before updating."] }
      let previous = approvedPlan
      approvedPlan = nil
      let retry = resumable
      resumable = nil
      guard action != "aiResume" || retry == install else {
        return ["error": "Check the saved services again before starting them."]
      }
      guard action != "aiInstall" || previous == install else {
        return ["error": "Check the install plan again before installing."]
      }
      #if !LOGIOS_TEST
      let alert = NSAlert()
      if action == "aiUpdate" {
        alert.messageText = "Update Logios on \(install.label)?"
        alert.informativeText = "Rebuild and restart only the dashboard. Keep its saved data and leave Hermes and other services running."
      } else if action == "aiResume" {
        alert.messageText = "Start the saved services on \(install.label)?"
        alert.informativeText = "Docker will rebuild and start \(install.tools) and the dashboard on port \(install.port). This can restart running services."
          + (install.starter ? " Retry downloading both starter models." : "")
      } else if action == "aiInstall" {
        alert.messageText = "Install on \(install.label)?"
        alert.informativeText = "\(install.tools)\nDownload images and start a private Docker dashboard on port \(install.port)."
          + (install.starter ? " Download both Qwen starter models (several GB)." : "")
          + (install.profiles.contains("automation") ? " Check n8n’s license before approving." : "")
      } else if action == "openStack" {
        alert.messageText = "Open \(install.label)?"
        alert.informativeText = (install.local ? "Sign in to your local Docker dashboard." :
          "Send the bundled installer over SSH and sign in through a private tunnel.")
          + (dashboard.stackView == nil ? "" : " This disconnects the other dashboard.")
          + (onLaunch ? " Save this SSH address and reconnect automatically each time Logios starts." : "")
      } else {
        alert.messageText = action == "aiPlan" ? "Check installation on \(install.label)?" : "Check services on \(install.label)?"
        alert.informativeText = install.local ? "Check Docker on this Mac without starting services." :
          "Send the bundled installer over SSH for a temporary check. No services will be started."
      }
      alert.addButton(withTitle: "Cancel")
      alert.addButton(withTitle: action == "aiUpdate" ? "Update" : action == "aiResume" ? "Start" : action == "aiInstall" ? "Install" : action == "openStack" ? "Open" : "Check")
      guard alert.runModal() == .alertSecondButtonReturn else { return cancelled }
      #endif
      guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
      if action == "openStack" {
        do { try await dashboard.openStack(install, archive: archive, models: request["section"] == "models") }
        catch {
          return ["error": install.local ? "Start Docker and check that Logios is running on this Mac." :
            "Check SSH access, free tunnel ports and the running dashboard. For private HTTPS, use its configured address."]
        }
        if !install.local && (request["remember"] == "yes" || onLaunch) {
          do {
            try saveHosts([value] + hosts().filter { $0 != value })
            if onLaunch { try setStartup(value) }
          }
          catch { return ["error": "Connected, but couldn’t save this address."] }
        }
        return ["state": "opened"]
      }
      let home = dashboard.companion.home
      let result = try await Task.detached {
        try install.run(action: action, archive: archive, home: home)
      }.value
      guard dashboard.acceptsSetup(message) else { throw AppFailure.generationFailed }
      if action == "aiPlan", result["planAccess"] == "update" { dashboardUpgrade = install }
      if action == "aiStatus", result["resume"] == "yes" { resumable = install }
      if result["state"] == "ready" { approvedPlan = install }
      if !install.local {
        let running = result["state"] == "running" && install.profiles.contains("hermes")
        hermesHost = running || result["hermes"] == "yes" ? install.host : nil
      }
      return result
    case "installer":
      let name = "Logios Setup"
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
      let folder = parent.appendingPathComponent(name, isDirectory: true)
      let files = FileManager.default
      do {
        try files.createDirectory(
          at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
      } catch {
        return ["error": "Choose a writable location without an existing \(name) folder."]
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
      if action == "check", value == "lab" {
        return ["host": value, "inventory": ["arch": "x86_64", "available": 16384, "disk": 90,
          "dockerDisk": true, "cores": 8, "python": true, "docker": "28.1", "compose": true] as [String: Any]] as [String: Any]
      }
      guard action == "check", value == "workshop" else { throw AppFailure.generationFailed }
      return ["host": value, "issue": "trust"]
      #else
      let alert = NSAlert()
      if action == "check" {
        guard StackInstall.validHost(value)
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
