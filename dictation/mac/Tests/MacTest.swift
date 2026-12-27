import AppKit
import BouncerCore
import Carbon
import SwiftUI

@MainActor
enum MacTest {
  final class Window: NSWindow {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
  }

  static var approveReview = false

  // Keep the Carbon handler and synthesize conflicts inside this process.
  // Never claim a global shortcut from a running copy of Logios.
  static var bindings: [UInt32: HotkeyShortcut] = [:]
  static func bind(_ shortcut: HotkeyShortcut, id: UInt32) -> Bool {
    guard !bindings.values.contains(shortcut) else { return false }
    bindings[id] = shortcut
    return true
  }

  static func capture(_ window: NSWindow, _ name: String) async throws {
    guard let directory = ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"],
      let view = window.contentView
    else { return }
    try await Task.sleep(for: .milliseconds(350))
    view.layoutSubtreeIfNeeded()
    guard let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
      throw AppFailure.generationFailed
    }
    view.cacheDisplay(in: view.bounds, to: bitmap)
    let image = NSImage(size: view.bounds.size)
    image.lockFocus()
    window.backgroundColor.setFill()
    view.bounds.fill()
    bitmap.draw(
      in: view.bounds, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: false,
      hints: nil)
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
      dashboard.localBoard == nil, window.isVisible
    else { throw AppFailure.generationFailed }
    defer { window.close() }
    try await capture(window, "startup-recovery")
    controller.hub.shortcuts()
    precondition(dashboard.settingsVisible && window.isVisible)
    dashboard.finishSettings()
    try FileManager.default.createSymbolicLink(
      at: executable, withDestinationURL: helper.executable)
    dashboard.start()
    try await UnifiedTest.wait { dashboard.localBoard?.setupVisible == true }
    precondition(dashboard.localBoard?.view.window === window)
    print("Startup failure, independent Settings and retry in the same window passed.")
  }

  static func check(_ controller: Dictation) async throws {
    let hub = controller.hub
    guard let window = hub.dashboard.localBoard?.view.window else {
      throw AppFailure.generationFailed
    }
    let menu = NSMenu()
    let dock = controller.applicationDockMenu(NSApp)
    precondition(dock?.items.first?.action == #selector(MacHub.show))
    precondition(dock?.items.last?.action == #selector(MacHub.settings))
    Dashboard.installMenus(menu, hub: hub)
    guard let entry = menu.items.first?.submenu?.items.first(where: { $0.keyEquivalent == "," }),
      entry.target === hub, entry.action == #selector(MacHub.settings)
    else { throw AppFailure.generationFailed }
    hub.shortcuts()
    precondition(hub.dashboard.settingsVisible && hub.pane == .shortcuts)
    precondition(hub.dashboard.localBoard?.view.isHidden == true)
    precondition(!hub.dashboard.acceptsSetup)
    let blocked = try? await hub.dashboard.setup.perform(["action": "startOnMac", "value": ""])
    precondition(blocked == nil)
    let panel = window
    let keys = controller.bindings
    let original = keys.assigned
    precondition(original == MacAction.defaults)
    controller.registerShortcuts()
    precondition(keys.live.count == keys.assigned.count)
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
    for pane in MacPane.allCases
    where pane != .shortcuts && pane != .hermes && pane.destination == nil {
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
    precondition(bind(second, id: 1))
    keys.set(.dictate, second)
    precondition(keys.live[.dictate] == id && keys.error != nil && keys.assigned[.dictate] == first)
    bindings.removeValue(forKey: 1)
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
    precondition(keys.assigned == original)
    print("Keyboard recording, conflict rollback, clear, persistence and Settings re-entry passed.")
    window.miniaturize(nil)
    try await Task.sleep(for: .milliseconds(400))
    precondition(window.isMiniaturized)
    _ = controller.applicationShouldHandleReopen(NSApp, hasVisibleWindows: false)
    try await Task.sleep(for: .milliseconds(400))
    precondition(!window.isMiniaturized && window.isVisible)
    precondition(window.alphaValue == 0 && window.ignoresMouseEvents && window.level == .normal)
    precondition(!window.collectionBehavior.contains(.canJoinAllSpaces) && !window.isKeyWindow)
    print("Dashboard returned from minimized and closed states without a visible overlay.")
  }
}

extension MacTest {
  static func approvals(_ board: NativeBoard, dashboard: Dashboard) async throws {
    let workspace = try await board.api.call("mail/workspace")
    guard workspace["mac"].flag, let box = workspace["boxes"].list.first else {
      throw BoardError("Missing Mac mail fixture")
    }
    let file = try await board.api.data("mail/files/fixture/0", attachment: true)
    precondition(file == Data("Mail download check".utf8))
    let safe = await MessageText.formatted(
      "<p>Hello <b>world</b></p><script>hidden</script><img src='https://invalid.example'><a href='file:///'>OK</a>"
    )
    precondition(
      safe.map { String($0.characters) } == "Hello world\nOK"
        && safe?.runs.allSatisfy({ $0.link == nil }) == true)
    let doc = DraftDocument.encode(NSAttributedString(string: "Studio notes\nMonday"))
    let input: Payload = [
      "to": "alex@example.invalid", "subject": "Studio", "cc": "copy@example.invalid",
      "bcc": "hidden@example.invalid",
      "account": .string(box.id), "doc": doc,
      "files": .array([["name": "notes.txt", "data": .string(file.base64EncodedString())]]),
    ]
    let draft = try await board.api.call("mail/compose", "POST", input)["draft"]
    precondition(!draft.id.isEmpty && DraftDocument.decode(draft).string.contains("Monday"))
    let cancelled = try await dashboard.approve("send", item: draft, board: board)
    precondition(!cancelled)
    defer { approveReview = false }
    approveReview = true
    let forged = MailApproval().confirm(
      draft.with(["action": "discard"]).json, machine: board.name)!
    do {
      try await board.api.call(
        "mail/approve", "POST", JSONDecoder().decode(Payload.self, from: Data(forged.utf8)))
      throw AppFailure.generationFailed
    } catch let failure as BoardError { precondition(failure.code == 403) }
    let revision = try await board.api.call(
      "mail/compose", "POST", draft.with(["subject": "Revised notes"]))["draft"]
    do {
      _ = try await dashboard.approve("discard", item: draft, board: board)
      throw AppFailure.generationFailed
    } catch let failure as BoardError { precondition(failure.code == 409) }
    let discarded = try await dashboard.approve("discard", item: revision, board: board)
    precondition(discarded)
    print(
      "Inert mail, attachment, new draft, send cancellation, wrong key and stale revision rejection, signed discard passed."
    )
  }

  static var rendered = ""
  static func dialog<V: View>(_ view: V, _ name: String, size: NSSize) async throws {
    let host = NSHostingView(rootView: view)
    let panel = Window(
      contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless], backing: .buffered,
      defer: false)
    panel.isReleasedWhenClosed = false
    panel.appearance = NSAppearance(named: .darkAqua)
    panel.backgroundColor = NSColor(white: 0.09, alpha: 1)
    panel.contentView = host
    Dashboard.present(panel)
    defer { panel.close() }
    host.layoutSubtreeIfNeeded()
    try await capture(panel, name)
  }

  static func inbox(_ local: NativeBoard, window: NSWindow, dashboard: Dashboard) async throws {
    let link = URL(
      string: "http://127.0.0.1:" + CommandLine.arguments[3] + "/#ticket="
        + String(repeating: "0", count: 64))!
    let api = try await MailApproval().prepare(link)
    for path in ["redirect", "../outside", "http://example.invalid/api/"] {
      let response = try? await api.data(path)
      precondition(response == nil)
    }
    let fixture = NativeBoard(api, host: "mail-fixture", dashboard: dashboard)
    let store = fixture.inbox
    let run = "fixture"
    var states = [String]()
    try await api.follow("chat", ["id": .string(run)], run: run) { event in
      states.append(event["text"].text)
    }
    precondition(states == ["Partial", "Resumed"])
    print("Stream cut, transient error and resume by ID without replay passed.")
    guard let content = local.view.superview else { throw AppFailure.generationFailed }
    local.view.isHidden = true
    fixture.go(.code)
    fixture.mount(in: content, below: nil)
    let header = window.contentView?.subviews.compactMap { $0 as? DashboardBar }.first
    header?.display(fixture)
    defer {
      header?.display(local)
      fixture.stop()
      local.view.isHidden = false
    }
    try await UnifiedTest.wait { !fixture.snapshot["threads"].list.isEmpty }
    try await capture(window, "activity")
    fixture.feedback = "Defaults saved"
    fixture.go(.mail)
    precondition(fixture.feedback.isEmpty)
    try await UnifiedTest.wait {
      store.rows.count == 288 && store.table?.numberOfRows == 288 && rendered == store.chosen
    }
    guard let table = store.table else { throw AppFailure.generationFailed }
    func click(_ index: Int, _ flags: NSEvent.ModifierFlags = []) {
      let row = table.rect(ofRow: index)
      let location = table.convert(NSPoint(x: row.midX, y: row.midY), to: nil)
      let event = NSEvent.mouseEvent(
        with: .leftMouseDown, location: location, modifierFlags: flags, timestamp: 0,
        windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
      table.mouseDown(with: event)
    }
    try await capture(window, "mail")
    var reply = store.rows[0].reply(all: true)
    reply["text"] = "Hi Mae,\n\nI’ll check the sketches before Friday.\n\nAlex"
    try await dialog(
      MailComposer(store: store, initial: reply), "compose", size: NSSize(width: 630, height: 570))
    try await dialog(InboxGroups(store: store), "groups", size: NSSize(width: 380, height: 340))
    var times = [Double]()
    var layouts = [Double]()
    for i in 0..<36 {
      let row = (i + 1) % 6
      let start = ContinuousClock.now
      click(row)
      while rendered != store.rows[row].id || table.selectedRow != row {
        content.layoutSubtreeIfNeeded()
        content.displayIfNeeded()
        CATransaction.flush()
        if rendered == store.rows[row].id && table.selectedRow == row { break }
        if start.duration(to: .now) > .seconds(2) {
          throw BoardError(
            "Reader did not update at \(i), selection \(table.selectedRow), chosen \(store.chosen == store.rows[row].id), appeared \(rendered == store.chosen)"
          )
        }
        try await Task.sleep(for: .microseconds(150))
      }
      let appeared = start.duration(to: .now)
      content.displayIfNeeded()
      CATransaction.flush()
      if i >= 6 {
        layouts.append(Double(appeared.components.attoseconds) / 1e15)
        times.append(Double(start.duration(to: .now).components.attoseconds) / 1e15)
      }
    }
    layouts.sort()
    times.sort()
    print(
      "288 messages, 30 table mouse-downs. Reader layout median",
      String(format: "%.2f", layouts[15]), "ms, p95", String(format: "%.2f", layouts[28]),
      "ms. Including display flush median", String(format: "%.2f", times[15]), "ms, p95",
      String(format: "%.2f", times[28]), "ms.")
    precondition(layouts[15] < 50)
    store.selecting = true
    click(0)
    click(2)
    click(6, .shift)
    precondition(store.selection.count == 6)
    try await capture(window, "mail-selection")
    await store.change(store.rows.filter { store.selection.contains($0.id) }, to: "done")
    precondition(store.rows.count == 282)
    store.showFolder("Done", filter: "Completed")
    try await UnifiedTest.wait { store.rows.count == 6 }
    await store.change(store.rows, to: "open")
    precondition(store.rows.isEmpty)
    try await capture(window, "mail-empty-done")
    await store.undo()
    precondition(store.rows.count == 6)
    store.folder = "Inbox"
    store.account = store.boxes[0].id
    try await UnifiedTest.wait { store.rows.count == 140 }
    store.account = ""
    store.query = "Friday planning"
    try await UnifiedTest.wait {
      !store.rows.isEmpty && store.rows.allSatisfy({ $0.subject.contains("Friday planning") })
    }
    await store.search(reset: true)
    precondition(store.rows.count == 41 && store.term == "Friday planning")
    window.setContentSize(NSSize(width: 445, height: 670))
    try await capture(window, "mail-compact")
    store.select(1)
    try await capture(window, "reader-compact")
    if ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"] != nil {
      let example = store.rows[1].item.with([
        "address": "alexandra.from.the.long.address.for.design.reviews@example.invalid",
        "from": "Alexandra Chen and the archive working group",
        "mailbox": "a.very.long.mailbox.for.the.whole.design.studio@example.invalid",
        "subject": "A longer subject for the design review and the new shared project archive",
        "cc": "other@example.invalid, team@example.invalid",
        "bcc": "archive@example.invalid",
      ])
      let detail = ReaderState()
      detail.expanded = true
      try await dialog(
        MessageReader(
          row: MailEntry(example), store: store, board: fixture, compact: true, detail: detail),
        "mail-details", size: NSSize(width: 370, height: 620))
      try await dialog(
        MailComposer(store: store, initial: example), "compose-copies",
        size: NSSize(width: 500, height: 580))
      store.reading = false
      window.setContentSize(NSSize(width: 720, height: 620))
      try await capture(window, "mail-split")
    }
    window.setContentSize(NSSize(width: 1100, height: 790))
    store.query = ""
    store.account = store.boxes[1].id
    // A selected inbox has older mail and FYI messages, but nothing in Needs you.
    store.workspace["rows"] = .array(store.workspace["rows"].list.map { $0.with(["bucket": "fyi"]) })
    store.workspace["boxes"] = .array([
      store.boxes[0].with(["online": .bool(false)]),
      store.boxes[1].with(["cursor": "older"]),
    ])
    store.bucket = "needs"
    try await UnifiedTest.wait { store.rows.isEmpty && !store.loading && !store.searching }
    precondition(store.hasMore && store.unavailable.isEmpty)
    try await capture(window, "mail-empty")
    window.setContentSize(NSSize(width: 410, height: 630))
    try await capture(window, "mail-empty-compact")
    store.bucket = "all"
    try await UnifiedTest.wait { !store.rows.isEmpty && store.table?.window === window }
    store.query = "Absent from all subjects"
    try await UnifiedTest.wait { store.rows.isEmpty }
    window.setContentSize(NSSize(width: 1100, height: 790))
    try await capture(window, "mail-empty-search")
    store.compose()
    try await UnifiedTest.wait { window.attachedSheet != nil }
    guard let sheet = window.attachedSheet, store.draft?["account"].text == store.account else {
      throw AppFailure.generationFailed
    }
    try await capture(sheet, "compose-sheet")
    store.draft = nil
    try await UnifiedTest.wait { window.attachedSheet == nil }
    precondition(fixture.error.isEmpty)
    print("Empty mail, compact filters, recovery, new message sheet and sending account passed.")
    print(
      "Manual selection, Shift range, Done, Reopen, Undo, account filters and local and provider search passed."
    )
  }
}

extension MacTest {
  static func installer(_ local: NativeBoard, dashboard: Dashboard, window: NSWindow) async throws {
    let plan = local.planner
    plan.stage = .stack
    plan.host = "lab"
    plan.profiles = []
    func run(_ action: String) async throws -> Payload {
      try await dashboard.setup.perform(plan.request(action))
    }
    let hardware = try await run("check")
    let challenge = try await dashboard.setup.perform(["action": "check", "value": "workshop"])
    precondition(hardware["inventory"]["cores"].int == 8 && challenge["issue"] == "trust")
    let pairing = try await run("export")
    precondition(!pairing["key"].text.isEmpty && pairing["script"] == .null)
    let unplanned = try await run("aiInstall")
    precondition(!unplanned["error"].text.isEmpty)
    plan.result = try await run("aiPlan")
    precondition(plan.result["state"] == "ready")
    try await capture(window, "install-plan")
    plan.result = try await run("aiInstall")
    precondition(plan.result["state"] == "running")
    plan.profiles = ["hermes"]
    plan.result = try await run("aiPlan")
    precondition(plan.result["state"] == "ready")
    let failed = try await run("aiInstall")
    precondition(failed["error"].text.contains("networks") && !failed.json.contains("discard-me"))
    plan.result = try await run("aiStatus")
    precondition(plan.result["resume"] == "yes" && !plan.result.json.contains("discard-me"))
    try await capture(window, "server-status")
    plan.result = try await run("aiResume")
    precondition(plan.result["state"] == "running")
    plan.stage = .welcome
    try await Task.sleep(for: .milliseconds(350))
    plan.auth = try await run("hermesStart")
    for _ in 0..<90 {
      try await Task.sleep(for: .milliseconds(60))
      plan.auth = try await run("hermesStatus")
      precondition(!plan.auth.json.contains("discard-me"))
      if plan.auth["phase"] == "models" { break }
    }
    guard plan.auth["phase"] == "models" else {
      throw BoardError("Failed at Hermes phase " + plan.auth["phase"].text)
    }
    plan.modelIndex = 1
    plan.auth = try await run("hermesSave")
    for _ in 0..<50 {
      if plan.auth["phase"] == "connected" { break }
      try await Task.sleep(for: .milliseconds(60))
      plan.auth = try await run("hermesStatus")
    }
    precondition(plan.auth["phase"] == "connected")
    let export = try await run("installer")
    let duplicate = try await run("installer")
    precondition(export["saved"] == "yes" && !duplicate["error"].text.isEmpty)
    print(
      "Approved plan binding, failed install, sanitized status, restart, Hermes login and private installer export passed."
    )
  }

  static func server(_ controller: Dictation, lab: StackInstall, window: NSWindow) async throws {
    let hub = controller.hub
    let dashboard = hub.dashboard
    let helper = dashboard.companion
    try dashboard.machines.saveHosts(["lab"])
    try await dashboard.openStack(lab, archive: dashboard.archive, section: "models")
    guard let server = dashboard.stackBoard, let local = dashboard.localBoard else {
      throw AppFailure.generationFailed
    }
    try await UnifiedTest.wait { server.snapshot != .null }
    precondition(dashboard.settingsVisible && hub.pane == .models && !dashboard.acceptsSetup)
    precondition(!dashboard.canInteract(local) && !server.setupVisible)
    try await capture(window, "server-models")
    dashboard.finishSettings()
    let blocked = try? await dashboard.setup.perform(["action": "startOnMac", "value": ""])
    precondition(blocked == nil)
    let workspace = try await server.api.call("mail/workspace")
    precondition(workspace["mac"].flag && workspace["boxes"].list.isEmpty)
    let speech = try await dashboard.installDictation(on: server)
    precondition(speech == "ready")
    server.arrange("Side") { $0.hidden = ["Machines"] }
    precondition(local.layout("Side").hidden == ["Limits"])
    try await capture(window, "server")
    dashboard.selectStack(false)
    precondition(
      dashboard.canInteract(local) && server.view.isHidden && !dashboard.canInteract(server))
    dashboard.selectStack(true)
    func readings(_ board: NativeBoard) async throws -> Bool {
      try await board.api.call("snapshot")["machines"].list.contains {
        $0.id == "connected-mac" && $0["stats"]["cores"].int > 0
      }
    }
    guard try await !readings(server) else { throw AppFailure.generationFailed }
    dashboard.setSharing(true, with: "lab")
    try await UnifiedTest.wait { dashboard.sharing == .active }
    guard try await readings(server), MachineStore(home: helper.home).sharing == ["lab"] else {
      throw AppFailure.generationFailed
    }
    hub.machines()
    try await capture(window, "sharing")
    dashboard.finishSettings()
    dashboard.disconnectStack()
    let archive = dashboard.archive
    try await Task.detached {
      guard
        let invite = try PhoneInvite.request(
          host: "lab", archive: archive, home: helper.home, revoke: false),
        try invite.image().width > 20,
        try PhoneInvite.request(host: "lab", archive: archive, home: helper.home, revoke: true)
          == nil,
        try HermesCatalog.request(host: "lab", archive: archive, home: helper.home).models.count
          == 5
      else { throw AppFailure.generationFailed }
    }.value
    try await dashboard.openStack(lab, archive: archive)
    try await UnifiedTest.wait { dashboard.sharing == .active }
    guard let resumed = dashboard.stackBoard, try await readings(resumed) else {
      throw AppFailure.generationFailed
    }
    precondition(resumed.layout("Side").hidden == ["Machines"])
    dashboard.setSharing(false, with: "lab")
    try await UnifiedTest.wait { dashboard.sharing == .off }
    guard try await !readings(resumed), MachineStore(home: helper.home).sharing.isEmpty else {
      throw AppFailure.generationFailed
    }
    dashboard.disconnectStack()
    print(
      "SSH host and session isolation, remote setup, model list, pairing fixture and sharing opt-in, reconnect and revocation passed."
    )
  }
}
extension MacTest {
  // Capture real AppKit frames without taking focus or recording the user's desktop.
  static func navigation(_ board: NativeBoard, window: NSWindow) async throws {
    guard let folder = ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"],
      let header = window.contentView?.subviews.compactMap({ $0 as? DashboardBar }).first
    else { return }
    let out = URL(filePath: folder).appending(path: "navigation", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
    var frames = [NSBitmapImageRep]()
    for page in [BoardPage.mail, .code, .machines, .home] {
      board.go(page)
      let start = CACurrentMediaTime()
      while CACurrentMediaTime() - start < 0.6 {
        guard let frame = header.bitmapImageRepForCachingDisplay(in: header.bounds) else {
          throw AppFailure.generationFailed
        }
        header.cacheDisplay(in: header.bounds, to: frame)
        frames.append(frame)
        try await Task.sleep(for: .milliseconds(16))
      }
    }
    for (index, frame) in frames.enumerated() {
      guard let png = frame.representation(using: .png, properties: [:]) else {
        throw AppFailure.generationFailed
      }
      try png.write(to: out.appending(path: String(format: "%04d.png", index)))
    }
  }
}
