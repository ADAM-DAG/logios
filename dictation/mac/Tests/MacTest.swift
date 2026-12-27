import AppKit
import BouncerCore
import Carbon
import WebKit

@MainActor
enum MacTest {
  // A locked display suspends WebKit's frame clock. Drive transitions in the
  // hidden local test window without changing the app or the remote document.
  static func keepAnimating(_ config: WKWebViewConfiguration) {
    config.preferences.inactiveSchedulingPolicy = .none
    let frames = WKUserScript(
      source: """
        if (document.hidden) {
          window.requestAnimationFrame = f => setTimeout(() => f(performance.now()), 16);
          window.cancelAnimationFrame = id => clearTimeout(id);
        }
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
    config.userContentController.addUserScript(frames)
  }

  static func capture(_ window: NSWindow, _ name: String, web: WKWebView? = nil) async throws {
    guard let directory = ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"],
      let view = window.contentView
    else { return }
    try await Task.sleep(for: .milliseconds(350))
    view.layoutSubtreeIfNeeded()
    let page = try await web?.takeSnapshot(configuration: nil)
    guard let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
      throw AppFailure.generationFailed
    }
    view.cacheDisplay(in: view.bounds, to: bitmap)
    let image = NSImage(size: view.bounds.size)
    image.lockFocus()
    bitmap.draw(in: view.bounds)
    if let page, let web { page.draw(in: view.convert(web.bounds, from: web)) }
    image.unlockFocus()
    guard let data = image.tiffRepresentation,
      let png = NSBitmapImageRep(data: data)?.representation(using: .png, properties: [:])
    else {
      throw AppFailure.generationFailed
    }
    try png.write(to: URL(fileURLWithPath: directory).appendingPathComponent(name + ".png"))
  }

  static func recovery(_ helper: Companion) async throws {
    // A missing executable should leave a usable window. Repair only the
    // isolated fixture, then retry in place with the verified bundled helper.
    let directory = helper.home.appendingPathComponent("recovery", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
    let executable = directory.appendingPathComponent("delayed-helper")
    let target = Companion(
      executable: executable, home: helper.home.appendingPathComponent("fresh-profile"))
    let dashboard = Dashboard(target)
    let controller = Dictation()
    controller.hub = MacHub(controller, dashboard: dashboard)
    dashboard.show()
    defer { dashboard.stop() }
    guard let window = NSApp.windows.first(where: { $0.delegate === dashboard }),
      dashboard.web == nil, window.isVisible
    else { throw AppFailure.generationFailed }
    defer { window.close() }
    try await capture(window, "startup-recovery")
    controller.hub.shortcuts()
    precondition(dashboard.settingsVisible && window.isVisible)
    dashboard.finishSettings()
    try FileManager.default.createSymbolicLink(
      at: executable, withDestinationURL: helper.executable)
    dashboard.start()
    try await UnifiedTest.wait(dashboard, for: "!!document.querySelector('.welcome-mark')")
    precondition(dashboard.web?.window === window)
    print("Startup failure, independent Settings and retry in the same window passed.")
  }

  static func check(_ controller: Dictation) async throws {
    let hub = controller.hub
    guard let window = hub.dashboard.web?.window else { throw AppFailure.generationFailed }
    let menu = NSMenu()
    let dock = controller.applicationDockMenu(NSApp)
    precondition(dock?.items.first?.action == #selector(MacHub.show))
    precondition(dock?.items.last?.action == #selector(MacHub.settings))
    Dashboard.installMenus(menu, hub: hub)
    guard let entry = menu.items.first?.submenu?.items.first(where: { $0.keyEquivalent == "," }),
      entry.target === hub, entry.action == #selector(MacHub.settings)
    else { throw AppFailure.generationFailed }
    guard
      let opened = try await hub.dashboard.web?.callAsyncJavaScript(
        "return (await window.webkit.messageHandlers.linuxSetup.postMessage({action:'macShortcuts',value:''})).state",
        arguments: [:], in: nil, contentWorld: .page) as? String, opened == "opened",
      hub.dashboard.settingsVisible, window.isVisible
    else { throw AppFailure.generationFailed }

    let panel = window
    let keys = controller.bindings
    let original = keys.assigned
    precondition(original == MacAction.defaults)
    controller.registerShortcuts()
    print("Default registrations available:", keys.live.count, "of", keys.assigned.count)
    try await capture(panel, "shortcuts")
    controller.prefs.set(true, forKey: "shareFn")
    controller.refreshShortcuts()
    let monitor = controller.functionMonitor
    monitor.startTest()
    monitor.sample(flags: [], keyCount: 0)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 0)
    precondition(monitor.test == .held && !controller.busy)
    monitor.sample(flags: [], keyCount: 0)
    precondition(monitor.test == .passed && !controller.busy)
    try await capture(panel, "fn-checked")
    hub.open(.dictation)
    precondition(monitor.test == .idle)
    monitor.startTest()
    hub.dashboard.finishSettings()
    precondition(monitor.test == .idle)
    controller.prefs.removeObject(forKey: "shareFn")
    controller.refreshShortcuts()
    controller.selectEngine(.auto)
    hub.open(.dictation)
    try await capture(panel, "paired-dictation")
    controller.selectEngine(.mac)
    for pane in MacPane.allCases where pane != .shortcuts && pane != .hermes && pane.destination == nil {
      hub.open(pane)
      try await capture(panel, pane.rawValue.lowercased())
    }
    hub.open(.shortcuts)
    panel.setContentSize(NSSize(width: 410, height: 645))
    try await capture(panel, "shortcuts-compact")
    let first = HotkeyShortcut(
      keyCode: UInt32(kVK_ANSI_Y), modifiers: UInt32(controlKey | optionKey | shiftKey | cmdKey))
    let second = HotkeyShortcut(keyCode: UInt32(kVK_ANSI_U), modifiers: first.modifiers)
    func event(_ code: Int, _ flags: NSEvent.ModifierFlags = []) -> NSEvent {
      NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0,
        windowNumber: panel.windowNumber, context: nil, characters: "",
        charactersIgnoringModifiers: "",
        isARepeat: false, keyCode: UInt16(code))!
    }
    defer { keys.stop() }
    keys.capture(.dictate)
    keys.receive(event(kVK_ANSI_J))
    precondition(keys.error != nil && keys.assigned == original)
    keys.receive(event(kVK_ANSI_Q, [.command]))
    precondition(keys.error != nil && keys.assigned == original)
    keys.receive(event(kVK_Escape))
    precondition(keys.recording == nil && keys.error == nil)
    keys.capture(.dictate)
    NSApp.sendEvent(event(kVK_ANSI_Y, [.control, .option, .command, .shift]))
    precondition(keys.assigned[.dictate] == first && keys.live[.dictate] != nil)
    try await capture(panel, "custom-keys")
    let id = keys.live[.dictate]!
    precondition(
      keys.handle(id, down: true) == .dictate && keys.handle(id, down: false) == .dictate)
    keys.capture(.improve)
    precondition(keys.handle(id, down: true) == nil && keys.error != nil)
    try await capture(panel, "shortcut-conflict")
    keys.cancel()
    var competing: EventHotKeyRef?
    precondition(
      RegisterEventHotKey(
        second.keyCode, second.modifiers, EventHotKeyID(signature: 123, id: 1),
        GetApplicationEventTarget(), 0, &competing) == noErr)
    keys.set(.dictate, second)
    precondition(keys.live[.dictate] == id && keys.error != nil && keys.assigned[.dictate] == first)
    UnregisterEventHotKey(competing)
    keys.set(.proofread, second)
    precondition(keys.live[.proofread] != nil)
    panel.setContentSize(NSSize(width: 760, height: 635))
    try await capture(panel, "shortcuts-edited")
    keys.capture(.dictate)
    keys.receive(event(kVK_Delete))
    precondition(keys.assigned[.dictate] == nil && keys.live[.dictate] == nil)
    for action in [MacAction.improve, .dictionary] {
      keys.set(action, first)
      guard let shortcut = keys.live[action], keys.handle(shortcut, down: true) == action else {
        throw AppFailure.generationFailed
      }
      keys.set(action, nil)
      precondition(keys.live[action] == nil && keys.assigned[action] == nil)
    }
    keys.set(.dashboard, first)
    precondition(keys.live[.dashboard] != nil && keys.handle(id, down: true) == nil)
    // Send a Carbon notification only to this application. No system-wide key events.
    window.performClose(nil)
    precondition(!window.isVisible)
    var eventRef: EventRef?
    guard
      CreateEvent(
        nil, OSType(kEventClassKeyboard), UInt32(kEventHotKeyPressed),
        GetCurrentEventTime(), 0, &eventRef) == noErr, let eventRef
    else { throw AppFailure.generationFailed }
    defer { ReleaseEvent(eventRef) }
    var keyID = EventHotKeyID(signature: 0x4C47_4453, id: keys.live[.dashboard]!)
    precondition(
      SetEventParameter(
        eventRef, EventParamName(kEventParamDirectObject),
        EventParamType(typeEventHotKeyID), MemoryLayout.size(ofValue: keyID), &keyID) == noErr)
    precondition(SendEventToEventTarget(eventRef, GetApplicationEventTarget()) == noErr)
    precondition(window.isVisible)
    print("Carbon Open Dashboard event restored the closed window.")
    let fresh = MacShortcuts(Shortcut(), defaults: controller.prefs)
    precondition(fresh.assigned == keys.assigned)
    keys.capture(.dictionary)
    panel.performClose(nil)
    precondition(keys.recording == nil)
    hub.settings()
    precondition(hub.dashboard.settingsVisible && panel.isVisible)
    hub.dashboard.finishSettings()
    panel.setContentSize(NSSize(width: 1100, height: 790))
    keys.restore()
    print(
      "Default restoration:",
      keys.assigned == original ? "registered" : "conflict preserved previous keys")
    // A previous beta may own the defaults. In that case restoration must roll back.
    precondition(
      keys.assigned == original || (keys.error != nil && keys.assigned == fresh.assigned))
    print("Keyboard recording, conflict rollback, clear, persistence and Settings re-entry passed.")
    window.miniaturize(nil)
    try await Task.sleep(for: .milliseconds(400))
    precondition(window.isMiniaturized)
    _ = controller.applicationShouldHandleReopen(NSApp, hasVisibleWindows: false)
    try await Task.sleep(for: .milliseconds(400))
    precondition(!window.isMiniaturized && window.isVisible)
    print("Dashboard returned from minimized and closed states.")
  }

  static func server(_ controller: Dictation, server: WKWebView) async throws {
    guard
      try await server.evaluateJavaScript(
        "!window.webkit?.messageHandlers?.linuxSetup") as? Bool == true
    else { throw AppFailure.generationFailed }
    guard let panel = server.window,
      let bar = panel.contentView?.subviews.compactMap({ $0 as? DashboardBar }).first,
      let settings = bar.subviews.compactMap({ $0 as? NSButton }).first(where: {
        $0.title == "Done"
      })
    else { throw AppFailure.generationFailed }
    if let frame = panel.contentView?.superview {
      let point = settings.convert(
        NSPoint(x: settings.bounds.midX, y: settings.bounds.midY), to: frame.superview)
      let hit = frame.hitTest(point)
      precondition(hit === settings || hit?.isDescendant(of: settings) == true)
    }
    let dashboard = controller.hub.dashboard
    precondition(dashboard.settingsVisible && controller.hub.pane == .models)
    precondition(server.frame.minX == MacSettings.sidebarWidth)
    try await capture(panel, "server-models", web: server)
    let shown = try await server.evaluateJavaScript("prompt('Logios Settings', 'hermes')")
    precondition(shown as? String == "ok" && controller.hub.pane == .hermes)
    let catalog = try HermesCatalog.request(host: "lab", archive: dashboard.archive, home: dashboard.companion.home)
    precondition(catalog.current == "studio/medium" && catalog.models.count == 5)
    try await Task.sleep(for: .milliseconds(500))
    try await capture(panel, "hermes-model")
    controller.hub.open(.models)
    settings.performClick(nil)
    precondition(!dashboard.settingsVisible && settings.title == "Settings")
    for _ in 0..<90 {
      if try await server.evaluateJavaScript("location.hash === ''") as? Bool == true { break }
      try await Task.sleep(for: .milliseconds(80))
    }
    settings.performClick(nil)
    precondition(dashboard.settingsVisible && dashboard.remoteVisible && controller.hub.pane == .dictation)
    try await capture(panel, "connected-dictation")
    controller.hub.open(.machines)
    try await capture(panel, "connected-machines")
    controller.hub.open(.services)
    for _ in 0..<90 {
      if try await server.evaluateJavaScript("!!document.querySelector('#setting-speech')") as? Bool == true { break }
      try await Task.sleep(for: .milliseconds(80))
    }
    guard try await server.evaluateJavaScript("!!document.querySelector('#setting-speech') && !window.webkit?.messageHandlers?.linuxSetup") as? Bool == true else { throw AppFailure.generationFailed }
    let size = panel.contentView!.bounds.size
    try await capture(panel, "server-dashboard", web: server)
    panel.setContentSize(NSSize(width: 408, height: 660))
    try await capture(panel, "server-compact", web: server)
    precondition(server.frame.minX == 0)
    panel.setContentSize(size)
    guard try await server.evaluateJavaScript("prompt('Logios Settings','dictation') === 'ok' && prompt('Logios Settings','enableStats') === null") as? Bool == true,
      controller.hub.pane == .dictation else { throw AppFailure.generationFailed }
    dashboard.finishSettings()
  }
}
