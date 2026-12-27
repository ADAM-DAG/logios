import AppKit
import BouncerCore
import FoundationModels

@main @MainActor
struct UnifiedTest {
  static func main() {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    Task {
      do {
        try await check()
        exit(0)
      } catch {
        print(
          "Failed unified app check:", type(of: error), (error as NSError).domain,
          (error as NSError).code)
        if let failure = error as? BoardError { print(failure.code, failure.message) }
        exit(1)
      }
    }
    app.run()
  }

  static func wait(line: Int = #line, _ condition: () -> Bool) async throws {
    for _ in 0..<300 {
      if condition() { return }
      try await Task.sleep(for: .milliseconds(50))
    }
    print("Timed out at line", line)
    throw AppFailure.timedOut
  }

  static func check() async throws {
    let helper = Companion(
      executable: URL(fileURLWithPath: CommandLine.arguments[1]),
      home: URL(fileURLWithPath: CommandLine.arguments[2]))
    NSApp.applicationIconImage = NSImage(
      contentsOf: helper.executable.deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("Resources/Logios.icns"))
    let menu = NSMenu()
    Dashboard.installMenus(menu)
    precondition(menu.item(at: 0)?.submenu?.items.last?.keyEquivalent == "q")
    precondition(menu.item(at: 1)?.submenu?.items.first?.keyEquivalent == "w")
    precondition(!HermesLogin.validURL("https://auth.openai.com/codex/device", for: "openai-codex"))
    precondition(!HermesLogin.validURL("https://x.ai@invalid.example", for: "xai-oauth"))
    try await MacTest.recovery(helper)
    let dashboard = Dashboard(helper)
    let controller = Dictation()
    let hub = MacHub(controller, dashboard: dashboard)
    controller.hub = hub
    defer { withExtendedLifetime(controller) {} }
    defer { dashboard.stop() }
    for (target, host, profiles) in [
      ("ssh", "", "ai"), ("mac", "lab", "ai"), ("ssh", "-host", "ai"),
      ("ssh", "lab", "--reconfigure"), ("ssh", "lab", "ai,ai"), ("ssh", "lab", "hermes,ai"),
    ] {
      let invalid = try? StackInstall(
        request: ["target": target, "profiles": profiles, "starter": "no"], value: host)
      precondition(invalid == nil)
    }
    let badStarter = try? StackInstall(
      request: ["target": "ssh", "profiles": "hermes", "starter": "yes"], value: "lab")
    precondition(badStarter == nil)
    let badProvider = try? StackInstall.hermesCommand(
      host: "lab", provider: "openai-codex;echo", archive: URL(fileURLWithPath: "/tmp/unused"))
    precondition(badProvider == nil)
    let split = try StackInstall(
      request: ["target": "ssh", "split": "yes", "profiles": "ai,voice", "starter": "yes"],
      value: "lab")
    precondition(split.port == 19887 && !split.local && split.starter)
    let mac = try StackInstall(
      request: ["target": "mac", "profiles": "kuma", "starter": "no"], value: "")
    precondition(mac.port == 8787 && mac.local && mac.tools == "Uptime Kuma")
    dashboard.show()
    try await wait {
      dashboard.localBoard?.setupVisible == true && dashboard.localBoard?.snapshot != .null
    }
    guard let local = dashboard.localBoard, let window = dashboard.window else {
      throw AppFailure.generationFailed
    }
    try await MacTest.capture(window, "welcome")
    try await MacTest.check(controller)
    try await local.loadCatalog()
    guard let model = local.catalog["ai"]["models"].list.first?.id else {
      throw BoardError("Missing test model")
    }
    let link: Payload = [
      "name": "Studio", "mode": "link", "url": "https://studio.example.invalid/",
    ]
    try await local.api.call("services/custom-studio?test=1", "PUT", link)
    try await local.api.call("services/custom-studio", "PUT", link)
    try await local.api.call("home/connections/custom-studio", "PUT", ["visible": .bool(false)])
    try await local.api.call("home/connections/custom-studio", "PUT", ["visible": .bool(true)])
    try await local.api.call("schedule", "PUT", ["times": .strings([]), "zone": "UTC"])
    try await local.api.call("service-alerts", "PUT", ["enabled": .bool(true)])
    let access = try await local.api.call("chat/access")
    let entry = access["entries"].list[0]
    let changed = try await local.api.call(
      "chat/access", "PUT", ["key": entry["key"], "mode": "ask", "revision": access["revision"]])
    precondition(changed["entries"].list[0]["mode"] == "ask")
    try await local.loadCatalog()
    precondition(local.catalog["preferences"]["serviceAlerts"].flag)
    print(
      "Service verification, connection, card visibility, alerts, schedule and Chat access passed.")
    let planner = local.planner
    planner.model = model
    planner.goal = "Chat and dictation"
    try await planner.suggest(local.api, local: true)
    precondition(planner.choices == ["models": "model", "speech": "choose"])
    planner.stage = .tools
    try await MacTest.capture(window, "tools")
    try await planner.makeReview(local.api, ai: true)
    precondition(planner.installations == ["": Set(["voice"])])
    try await MacTest.capture(window, "review")
    try await local.api.call("ready", "POST")
    local.setupVisible = false
    print("Manual and model-assisted setup and constrained plan passed.")
    try await local.api.call(
      "models", "PUT",
      ["chat": .string(model), "vision": "off", "mail": "off", "widgets": .string(model)])
    try await local.api.call("models/test", "POST", ["id": .string(model)])
    try await local.loadCatalog()
    let widget = newID()
    try await local.saveWidget(
      id: widget, title: "Studio notes", source: "<p>Review the sketches on Friday</p>",
      size: "medium")
    try await local.arrangeWidgets([["id": .string(widget), "size": "medium"]])
    precondition(local.widgets["home"].list.first?.id == widget)
    let image = try await local.api.data("widgets/" + widget + "/image?family=medium&scheme=dark")
    precondition(NSImage(data: image) != nil)
    try await local.saveWidget(
      id: widget, title: "Studio", source: "<p>Review on Monday</p>", size: "small")
    try await local.widgetAI("Plan for the studio", id: widget, size: "small")
    precondition(
      local.widgets["widgets"].list.contains(where: { $0.id == widget && $0.title == "Studio" }))
    let secondWidget = newID()
    try await local.saveWidget(
      id: secondWidget, title: "Agenda", source: "Meet Alex at 10", size: "medium")
    try await local.moveWidget(secondWidget, to: widget)
    let reordered = try await local.api.call("widgets")["home"].list
    precondition(reordered.map(\.id) == [secondWidget, widget])
    local.editHome = true
    try await MacTest.capture(window, "reorder-widgets")
    local.editHome = false
    try await local.arrangeWidgets([])
    local.widgets = try await local.api.call("widgets/" + secondWidget, "DELETE")
    local.widgets = try await local.api.call("widgets/" + widget, "DELETE")
    precondition(local.widgets["home"].list.isEmpty)
    local.arrange("Side") {
      $0.order.swapAt(0, 2)
      $0.hidden = ["Limits"]
    }
    precondition(
      DashboardCards.load(host: nil, defaults: local.defaults)["Side"]?.order.first == "Shortcuts")
    precondition(DashboardCards.load(host: "lab", defaults: local.defaults).isEmpty)
    await local.refresh()
    try await MacTest.capture(window, "home")
    try await MacTest.navigation(local, window: window)
    try await MacTest.dialog(
      WidgetEditor(board: local, widget: [:]), "widget", size: NSSize(width: 430, height: 400))
    try await MacTest.dialog(
      PlanEditor(board: local), "plans", size: NSSize(width: 450, height: 455))
    local.editHome = true
    try await MacTest.capture(window, "edit-home")
    local.editHome = false
    print("Widget save, render, edit, removal and machine-specific Home order passed.")
    local.ask()
    await local.chat.load()
    try await wait { local.navigationInTitleBar }
    precondition(!local.chat.canSubmit && local.chat.selectedRoute == model)
    precondition(local.chat.modelTitle == "fixture-editor")
    try await MacTest.capture(window, "ask-empty")
    local.chat.model = model
    local.chat.draft = "Summarize the changes from this morning."
    precondition(local.chat.canSubmit)
    try await MacTest.capture(window, "ask-ready")
    window.setContentSize(NSSize(width: 390, height: 525))
    try await wait { !local.navigationInTitleBar }
    try await MacTest.capture(window, "ask-compact")
    local.chat.draft =
      "Summarize the changes from this morning.\nWhich decisions are still open?\nGroup them by project and include the next steps."
    try await MacTest.capture(window, "ask-multiline")
    local.chat.draft = "Summarize the changes from this morning."
    window.setContentSize(NSSize(width: 930, height: 660))
    try await wait { local.navigationInTitleBar }
    try await MacTest.capture(window, "ask-split")
    window.setContentSize(NSSize(width: 1100, height: 790))
    local.chat.draft = "Hello from the studio"
    try await wait { (window.firstResponder as? NSTextView)?.string == local.chat.draft }
    guard let editor = window.firstResponder as? NSTextView else {
      throw AppFailure.generationFailed
    }
    func pressReturn(_ flags: NSEvent.ModifierFlags = []) {
      let event = NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
        context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false,
        keyCode: 36)!
      window.sendEvent(event)
    }
    editor.setSelectedRange(NSRange(location: 5, length: 1))
    pressReturn([.shift])
    try await wait { local.chat.draft == "Hello\nfrom the studio" && local.chat.turns.isEmpty }
    pressReturn()
    try await wait { local.chat.draft.isEmpty && local.chat.turns.count == 1 }
    print("Ask Shift-Return replaced the selection with a newline and Return submitted once.")
    local.chat.reply("Hello again")
    try await wait { !local.chat.busy }
    guard local.chat.turns.count == 2,
      local.chat.turns.allSatisfy({ $0.answer == "Native stream" && !$0.failed })
    else {
      throw BoardError("Stream or queued reply failed")
    }
    try await MacTest.capture(window, "ask")
    let png = helper.home.appendingPathComponent("widget.png")
    try await Task.detached { try image.write(to: png, options: .withoutOverwriting) }.value
    local.chat.add([png])
    try await wait { local.chat.photos.count == 1 }
    precondition(local.chat.photoModel == nil && !local.chat.canSubmit)
    local.chat.draft = "Describe this widget"
    local.chat.send()
    precondition(local.chat.photos.count == 1 && !local.error.isEmpty && !local.chat.busy)
    local.error = ""
    let routes: Payload = [
      "chat": .string(model), "vision": .string(model), "mail": "off", "widgets": .string(model),
    ]
    try await local.api.call("models", "PUT", routes)
    await local.chat.load()
    precondition(local.chat.photoModel?.id == model && local.chat.canSubmit)
    try await MacTest.capture(window, "photo")
    local.chat.send()
    local.chat.reply("Next question")
    try await wait { !local.chat.busy }
    precondition(local.chat.turns.count == 4 && local.chat.turns[2].model == model)
    precondition(!local.chat.turns[2].failed && local.chat.turns[3].photos.isEmpty)
    try await local.api.call("models", "PUT", routes.with(["vision": "off"]))
    local.chat.add([png])
    try await wait { local.chat.photos.count == 1 }
    local.chat.send()
    try await wait { !local.chat.busy }
    precondition(local.chat.turns.last?.failed == true)
    print("Photo preview, explicit photo route, queued text and changed route rejection passed.")
    let text = "# Status\n|Name|State|\n|---|---|\n|Studio|Ready|\n```swift\nlet value = 5\n```"
    let blocks = await AnswerBlock.blocks(text)
    precondition(blocks.count == 3)
    try await local.chat.reset()
    precondition(local.chat.turns.isEmpty)
    print("Selected model, streaming, queue and reset passed.")
    for page in [BoardPage.code, .machines, .home] {
      local.go(page)
      try await MacTest.capture(window, page.rawValue.lowercased())
    }
    window.setContentSize(NSSize(width: 445, height: 670))
    try await MacTest.capture(window, "home-compact")
    window.setContentSize(NSSize(width: 1100, height: 790))
    try await MacTest.approvals(local, dashboard: dashboard)
    try await MacTest.inbox(local, window: window, dashboard: dashboard)
    for pane in [MacPane.services, .models, .access, .preferences] {
      hub.open(pane)
      try await MacTest.capture(
        window, pane.rawValue.lowercased().replacingOccurrences(of: " ", with: "-"))
    }
    dashboard.configureSpeech()
    try await MacTest.capture(window, "speech-service")
    dashboard.finishSettings()
    let sample = try SpeechSample.make()
    guard sample.starts(with: Data("RIFF".utf8)), sample.count > 16000,
      SpeechSample.matches(try await dashboard.speechTest(sample, host: "")),
      !SpeechSample.matches("Unexpected words"),
      (try? await dashboard.dictate(sample, language: "en", host: "other")) == nil
    else { throw AppFailure.generationFailed }
    let recording = helper.home.appendingPathComponent("private-name.wav")
    try await Task.detached { try sample.write(to: recording, options: .withoutOverwriting) }.value
    local.go(.home)
    local.note = "Friday"
    local.voice.transcribe(.file(recording), into: .note, on: local)
    try await wait { local.voice.destination == nil }
    guard local.note.hasPrefix("Friday Hello"), local.chat.draft.isEmpty else {
      throw BoardError("Quick note transcript missing")
    }
    local.ask()
    local.voice.transcribe(.file(recording), into: .ask, on: local)
    try await wait { local.voice.destination == nil }
    precondition(SpeechSample.matches(local.chat.draft))
    local.voice.transcribe(.file(recording), into: .ask, on: local)
    local.go(.home)
    precondition(local.voice.destination == nil)
    local.chat.draft = ""
    local.arrange("Main") { $0.order = ["Quick note"] + $0.order.filter { $0 != "Quick note" } }
    try await MacTest.capture(window, "quick-note")
    print("Generated WAV, Quick note and Ask transcripts, cancellation and host mismatch passed.")
    dashboard.showSetup()
    precondition(local.setupVisible)
    try await MacTest.installer(local, dashboard: dashboard, window: window)
    local.setupVisible = false
    let lab = try StackInstall(request: ["target": "ssh", "starter": "no"], value: "lab")
    try await MacTest.server(controller, lab: lab, window: window)
    local.signOut()
    try await wait { local.signedOut }
    try await MacTest.capture(window, "signed-out")
    dashboard.signIn()
    try await wait { dashboard.localBoard !== local && dashboard.localBoard?.snapshot != .null }
    guard let replacement = dashboard.localBoard else { throw AppFailure.generationFailed }
    precondition(!replacement.setupVisible && dashboard.canInteract(replacement))
    print("Local sign-out, new private session and service settings passed.")
    let providers = try await helper.models()
    guard providers.count == 1, let model = providers.first else {
      throw AppFailure.generationFailed
    }
    let writer = ServerProofreader(companion: helper, model: model)
    let proof = try await writer.correct("hello world.", limit: 500, command: .proofread)
    precondition(proof.corrected == "Hello world.")
    do {
      _ = try await writer.correct("Meet at 5.", limit: 500, command: .improveSentences)
      throw AppFailure.generationFailed
    } catch ValidationFailure.protectedTokens {}
    let url = try await helper.speechProvider()
    let speech = try await helper.transcribe(
      Data("placeholder".utf8), provider: url,
      language: "en", clean: true, accurate: true)
    precondition(speech.text == "Sample response." && !speech.local)
    print("Swift-to-Rust proofreading, protected numbers and speech fixture passed.")
    try Data().write(to: helper.home.appendingPathComponent("slow-login"))
    let opening = Task { try await dashboard.openStack(lab, archive: dashboard.archive) }
    let started = helper.home.appendingPathComponent("login-started")
    for _ in 0..<100 {
      if FileManager.default.fileExists(atPath: started.path) { break }
      try await Task.sleep(for: .milliseconds(50))
    }
    guard FileManager.default.fileExists(atPath: started.path),
      dashboard.connecting == "lab", dashboard.stackBoard == nil, dashboard.canInteract(replacement)
    else { throw AppFailure.generationFailed }
    let before = ContinuousClock.now
    dashboard.disconnectStack()
    do {
      try await opening.value
      throw AppFailure.generationFailed
    } catch is CancellationError {}
    precondition(before.duration(to: .now) < .seconds(2) && dashboard.connecting == nil)
    precondition(dashboard.canInteract(replacement))
    print("A stalled server login stayed cancellable with the Mac dashboard active.")
    if SystemLanguageModel.default.isAvailable {
      let result = try await OnDeviceModel().correct(
        "i have a meeting at 12:30.", limit: 500, command: .proofread)
      precondition(result.corrected.contains("12:30"))
      print("Apple on-device proofreading returned a validated sample.")
    } else {
      print("Skipped local inference. Apple Intelligence is unavailable.")
    }
  }
}
