import AVFoundation
import AppKit
@preconcurrency import ApplicationServices

#if !LOGIOS_TEST
@main
#endif
@MainActor
final class Dictation: NSObject, NSApplicationDelegate, NSMenuDelegate {
  static func main() {
    umask(0o077)
    #if LOGIOS_UNIFIED
    // A provider can be disconnected while the helper is reading an upload.
    signal(SIGPIPE, SIG_IGN)
    #endif
    let app = NSApplication.shared
    #if LOGIOS_UNIFIED && !LOGIOS_TEST
    if CommandLine.arguments.dropFirst().first == "--check-native" {
      Dashboard.checkBundle(app)
      return
    }
    #endif
    let controller = Dictation()
    #if LOGIOS_UNIFIED
    app.setActivationPolicy(.regular)
    #else
    app.setActivationPolicy(.accessory)
    #endif
    app.delegate = controller
    withExtendedLifetime(controller) { app.run() }
  }

  #if LOGIOS_UNIFIED
  private static let recordings = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Caches/app.logios.mac.beta/Recordings", isDirectory: true)
  #else
  private static let recordings = FileManager.default.temporaryDirectory.appendingPathComponent(
    "app.logios.dictation.mac", isDirectory: true)
  #endif
  #if LOGIOS_UNIFIED
  lazy var hub = MacHub(self)
  lazy var bindings = MacShortcuts(shortcut, defaults: prefs)
  var busy: Bool { recorder != nil || task != nil }
  private var keyHint: String {
    if functionMonitor.installed { return "Hold Fn" }
    if shortcutOK, let key = bindings.assigned[.dictate] { return key.display }
    return "Start Dictation in the menu bar"
  }
  #else
  private var keyHint: String { functionMonitor.installed ? "Hold Fn" : "⌃⇧Space" }
  #endif
  #if LOGIOS_TEST && LOGIOS_UNIFIED
  let prefs = UserDefaults(suiteName: "app.logios.mac.test." + UUID().uuidString)!
  #else
  let prefs = UserDefaults.standard
  #endif
  private let shortcut = Shortcut()
  private let hud = Indicator()
  private let menu = NSMenu()
  private var item: NSStatusItem!
  private var gesture = Gesture()
  private var shortcutOK = false
  private var recorder: Capture?
  var inputSelection: String { prefs.string(forKey: "microphone") ?? "auto" }
  var inputs: [Microphone] = []
  private var timer: Timer?
  private var task: Task<Void, Never>?
  private var original: Insertion.Target?

  private struct RecordingPlan {
    let route: Transcriber.Route
    let pair: String?
    let provider: String
    let host: String
    let editor: ServerEditor?
    let automatic: Bool
    #if LOGIOS_UNIFIED
    var board: NativeBoard?
    #endif
  }
  private var plan: RecordingPlan?
  let functionMonitor = FunctionMonitor()
  private var fnSession = false
  var fnEnabled: Bool { !prefs.bool(forKey: "disableFn") }
  var flowRunning: Bool {
    !NSRunningApplication.runningApplications(withBundleIdentifier: "com.electron.wispr-flow")
      .isEmpty
  }
  var pausedForFlow: Bool { flowRunning && !prefs.bool(forKey: "shareFn") }
  // Accessibility can also be granted for proofreading alone. Require the
  // separate dictation preference before using it to insert text.
  var pasteEnabled: Bool { (prefs.object(forKey: "copyOnly") as? Bool) == false }
  var canPaste: Bool { AXIsProcessTrusted() && CGPreflightPostEventAccess() }
  private let library = Library()
  private let samples = TestSamples()
  private var recordingSession: String?
  private var expiryTimer: Timer?
  private var rewrite: Bool { prefs.bool(forKey: "rewriteDictation") }
  private var unformatted: String { library.recent.first?.raw ?? "" }
  private var last: String { library.recent.first?.text ?? "" }
  private func appStyle(_ id: String?) -> WritingStyle? {
    guard let id else { return nil }
    return WritingStyle(rawValue: prefs.string(forKey: "style." + id) ?? "")
  }
  var route: Transcriber.Route {
    if let saved = Transcriber.Route(rawValue: prefs.string(forKey: "route") ?? "") { return saved }
    #if LOGIOS_UNIFIED
    return .mac
    #else
    return .auto
    #endif
  }
  private var pairedEditor: ServerEditor? {
    route.usesPair ? ServerEditor.load() : nil
  }
  var language: String { prefs.string(forKey: "language") ?? "" }
  var style: WritingStyle {
    WritingStyle(rawValue: prefs.string(forKey: "writingStyle") ?? "")
      ?? (prefs.bool(forKey: "verbatim") ? .verbatim : .formatted)
  }
  private var contextual: Bool { !prefs.bool(forKey: "disableContext") }
  private var nearby: Bool { prefs.bool(forKey: "nearbyIdentifiers") }
  private var correctionKey: String {
    pairedEditor == nil ? "disableLocalModel" : "disableServerModel"
  }
  private var modelEnabled: Bool { !prefs.bool(forKey: correctionKey) }
  private var punctuate: Bool { !prefs.bool(forKey: "disablePunctuation") }
  private var liveEnabled: Bool { prefs.bool(forKey: "transcribeWhileSpeaking") }
  private var liveDraft: LiveDraft?
  private var lastWarmUp: TimeInterval = -.infinity
  private var accurate: Bool { prefs.object(forKey: "accurate") as? Bool ?? true }

  func applicationDidFinishLaunching(_ notification: Notification) {
    samples.expire()
    expiryTimer = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.samples.expire() }
    }
    // Only this app writes recordings in this private, per-user cache.
    if let stale = try? FileManager.default.contentsOfDirectory(
      at: Self.recordings, includingPropertiesForKeys: nil)
    {
      for file in stale
      where file.pathExtension == "wav"
        && UUID(uuidString: file.deletingPathExtension().lastPathComponent) != nil
      {
        if let modified = try? file.resourceValues(forKeys: [.contentModificationDateKey])
          .contentModificationDate,
          modified.timeIntervalSinceNow < -600
        {
          try? FileManager.default.removeItem(at: file)
        }
      }
    }
    inputs = Microphone.list()
    for name in [
      AVCaptureDevice.wasConnectedNotification, AVCaptureDevice.wasDisconnectedNotification,
    ] {
      NotificationCenter.default.addObserver(
        self, selector: #selector(refreshInputs(_:)), name: name, object: nil)
    }
    let main = NSMenu()
    let edit = NSMenu(title: "Edit")
    for (name, action, key) in [
      ("Undo", "undo:", "z"), ("Redo", "redo:", "Z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
      ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a"),
    ] {
      edit.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
    }
    main.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
    #if LOGIOS_UNIFIED
    Dashboard.installMenus(main, hub: hub)
    #endif
    NSApp.mainMenu = main
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    item.menu = menu
    menu.delegate = self
    registerShortcuts()
    functionMonitor.action = { [weak self] action in
      self?.functionKey(action)
    }
    let center = NSWorkspace.shared.notificationCenter
    for name in [
      NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification,
      NSWorkspace.didWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification,
    ] {
      center.addObserver(self, selector: #selector(workspaceChanged(_:)), name: name, object: nil)
    }
    for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification]
    {
      center.addObserver(self, selector: #selector(suspend(_:)), name: name, object: nil)
    }
    refreshShortcuts()
    appearance()
    #if LOGIOS_UNIFIED
    if bindings.assigned.count != bindings.live.count {
      hud.show("Shortcut busy • Settings → Shortcuts", "exclamationmark.triangle", duration: 4)
    }
    #else
    if !shortcutOK {
      hud.show("Shortcut busy • use the menu", "exclamationmark.triangle", duration: 4)
    }
    #endif
    if CommandLine.arguments.contains("--diagnostics") {
      let mic = Microphone.selected(inputSelection, devices: inputs)?.name ?? "unavailable"
      let state =
        "context=\(contextual) nearby=\(nearby) editor=\(EditingEngine.select(server: pairedEditor, localTranscript: route == .mac).location ?? "rules") autoEdit=\(modelEnabled) punctuation=\(punctuate) rewrite=\(rewrite) samples=\(samples.enabled) live=\(liveEnabled) input=\(mic) model=\(accurate ? "2B":"Nano") language=\(language.isEmpty ? "auto":language) shortcut=\(shortcutOK) mic=\(AVCaptureDevice.authorizationStatus(for:.audio).rawValue) paste=\(canPaste) fn=\(functionMonitor.installed) flow=\(flowRunning) offline=\(Transcriber.offlineReady) paired=\((try? Connection.load()) != nil)"
      Task {
        var reportState = state
        if CommandLine.arguments.contains("--check-editor"), route.usesPair,
          let server = pairedEditor
        {
          let sample = "I want the smaller model, I mean the larger one for dictation."
          let context = EnglishContext(
            engine: .server(server), punctuate: punctuate, rewrite: rewrite)
          let edited = await context.edit(sample)
          reportState += " serverCheck=\(edited == "I want the larger one for dictation.")"
          if punctuate {
            let questions = await context.review("Is it working now can I send it to them")
            reportState +=
              " punctuationCheck=\(questions.text == "Is it working now? Can I send it to them?")"
            if rewrite { reportState += " rewriteCheck=\(questions.rewrite == .used)" }
          }
        }
        print(reportState)
        let report = FileManager.default.homeDirectoryForCurrentUser
          .appendingPathComponent("Library/Application Support/Logios Dictation/diagnostics.txt")
        try? reportState.write(to: report, atomically: true, encoding: .utf8)
        NSApp.terminate(nil)
      }
      return
    }
    #if LOGIOS_UNIFIED
    hub.start()
    #else
    offerPasteAccess()
    #endif
    if CommandLine.arguments.contains("--library") { library.show() }
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    #if LOGIOS_UNIFIED
    hub.show()
    return false
    #else
    library.show()
    return true
    #endif
  }

  #if LOGIOS_UNIFIED
  func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
    let dock = NSMenu()
    dock.addItem(withTitle: "Open Dashboard", action: #selector(MacHub.show), keyEquivalent: "").target = hub
    dock.addItem(withTitle: "Machines…", action: #selector(MacHub.machines), keyEquivalent: "").target = hub
    dock.addItem(.separator())
    hub.addSettings(to: dock)
    return dock
  }
  #endif

  private func offerPasteAccess() {
    if pasteEnabled && !canPaste && AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
      && !prefs.bool(forKey: "askedAutoPasteV2")
    {
      prefs.set(true, forKey: "askedAutoPasteV2")
      requestPasteAccess()
    }
  }

  func registerShortcuts() {
    shortcut.event = { [weak self] id, down in self?.key(id, down) }
    #if LOGIOS_UNIFIED
    bindings.changed = { [weak self] in
      guard let self else { return }
      self.shortcutOK = self.bindings.live[.dictate] != nil
      self.gesture = Gesture()
      self.refreshShortcuts()
    }
    bindings.start()
    #else
    shortcutOK = shortcut.install()
    #endif
  }

  @objc private func workspaceChanged(_ notification: Notification) { refreshShortcuts() }
  func refreshShortcuts() {
    #if LOGIOS_UNIFIED
    if bindings.recording != nil {
      functionMonitor.enable(false)
      appearance()
      return
    }
    #endif
    functionMonitor.enable(fnEnabled && !pausedForFlow)
    appearance()
  }
  @objc private func suspend(_ notification: Notification) {
    functionMonitor.enable(false)
    gesture = Gesture()
    if recorder != nil || task != nil { cancel() }
  }

  private func functionKey(_ action: FunctionHold.Action) {
    #if LOGIOS_UNIFIED
    if bindings.recording != nil { return }
    #endif
    switch action {
    case .begin:
      guard fnEnabled, !pausedForFlow, recorder == nil else { return }
      guard task == nil else {
        hud.show("Still transcribing • hold again when ready", "waveform")
        return
      }
      toggle()
      fnSession = recorder != nil
    case .finish:
      guard fnSession, let recorder else { return }
      if recorder.elapsed < 0.18 { discard(silent: true) } else { finish() }
    case .cancel:
      if fnSession { discard(silent: true) }
    }
  }

  private func appearance() {
    guard item != nil else { return }
    let symbol =
      recorder != nil ? "record.circle.fill" : task != nil ? "ellipsis.circle" : "waveform"
    #if LOGIOS_UNIFIED
    let title = "Logios"
    let idle = NSImage(named: "LogiosMarkTemplate")
    #else
    let title = "Logios Dictation"
    let idle: NSImage? = nil
    #endif
    if recorder == nil, task == nil, let idle {
      idle.isTemplate = true
      item.button?.image = idle
    } else {
      item.button?.image = NSImage(systemSymbolName: symbol, accessibilityDescription: title)
    }
    item.button?.toolTip =
      "\(title) • \(keyHint)"
    #if LOGIOS_UNIFIED
    hub.objectWillChange.send()
    #endif
    item.button?.contentTintColor = recorder == nil ? nil : .systemRed
    shortcut.cancellable(recorder != nil || task != nil)
  }

  func menuNeedsUpdate(_ menu: NSMenu) {
    menu.removeAllItems()
    #if LOGIOS_UNIFIED
    hub.populate(menu)
    #endif
    let busy = recorder != nil || task != nil
    @discardableResult
    func row(_ title: String, _ action: Selector? = nil, in parent: NSMenu? = nil) -> NSMenuItem {
      let entry = NSMenuItem(title: title, action: action, keyEquivalent: "")
      entry.target = self
      (parent ?? menu).addItem(entry)
      return entry
    }
    refreshShortcuts()
    #if LOGIOS_UNIFIED
    if task != nil { row("Transcribing…") }
    if task == nil {
      row(recorder == nil ? bindings.title(.dictate).replacingOccurrences(of: "Dictate", with: "Start Dictation") : "Finish Dictation", #selector(toggle)).image =
        NSImage(systemSymbolName: recorder == nil ? "mic" : "stop.circle", accessibilityDescription: nil)
    }
    #else
    if recorder != nil {
      row("Listening…")
    } else if task != nil {
      row("Transcribing…")
    } else if functionMonitor.installed {
      row(shortcutOK ? "Hold fn  ·  Tap ⌃⇧Space" : "Hold fn to dictate")
    } else {
      row(shortcutOK ? "Hold or tap ⌃⇧Space" : "Use the menu to dictate")
    }
    if pasteEnabled && !canPaste { row("Allow Auto-Paste…", #selector(authorizePaste)) }
    if fnEnabled && pausedForFlow {
      row("Fn paused while Wispr Flow is open")
    }
    if task == nil {
      row(recorder == nil ? "Start Dictation" : "Finish Dictation", #selector(toggle))
    }
    #endif
    if busy { row("Cancel", #selector(cancel)) }
    if !last.isEmpty { row("Copy Last Transcript", #selector(copyLast)) }
    if unformatted != last && !unformatted.isEmpty {
      row("Copy Before Formatting", #selector(copyOriginal))
    }
    menu.addItem(.separator())
    #if LOGIOS_UNIFIED
    row(bindings.title(.dictionary), #selector(openLibrary)).image = NSImage(
      systemSymbolName: "book.closed", accessibilityDescription: nil)
    let options = NSMenu()
    row("Dictation Options").submenu = options
    #else
    row("Dictionary & Snippets…", #selector(openLibrary)).image = NSImage(
      systemSymbolName: "book.closed", accessibilityDescription: nil)
    let options = menu
    #endif
    let styles = NSMenu()
    let override = appStyle(NSWorkspace.shared.frontmostApplication?.bundleIdentifier)
    row("Text • " + (override ?? style).rawValue, in: options).submenu = styles
    if override != nil { row("Default style", in: styles) }
    for mode in WritingStyle.allCases {
      row(mode.rawValue, #selector(changeStyle(_:)), in: styles).state = style == mode ? .on : .off
    }
    if let app = NSWorkspace.shared.frontmostApplication, let id = app.bundleIdentifier,
      id != Bundle.main.bundleIdentifier
    {
      styles.addItem(.separator())
      let overrides = NSMenu()
      let current = appStyle(id)
      row("For " + (app.localizedName ?? id) + " • " + (current?.rawValue ?? "Default"), in: styles)
        .submenu = overrides
      for title in ["Default"] + WritingStyle.allCases.map(\.rawValue) {
        let choice = row(title, #selector(changeAppStyle(_:)), in: overrides)
        choice.representedObject = id
        choice.state = title == (current?.rawValue ?? "Default") ? .on : .off
      }
    }
    let editing = NSMenu()
    row("English Context", in: options).submenu = editing
    row("Contextual Editing", #selector(toggleContext), in: editing).state = contextual ? .on : .off
    if contextual {
      row("Use Nearby Code Names", #selector(toggleNearby), in: editing).state = nearby ? .on : .off
      if pairedEditor != nil {
        let choice = row("Server Corrections · Qwen 3.5 2B", #selector(toggleModel), in: editing)
        choice.state = modelEnabled && route.usesPair ? .on : .off
        choice.isEnabled = route.usesPair
        if modelEnabled && route.usesPair {
          row("Punctuate Every Dictation", #selector(togglePunctuation), in: editing).state =
            punctuate ? .on : .off
          if punctuate {
            row("Rewrite Full Message", #selector(toggleRewrite), in: editing).state =
              rewrite ? .on : .off
            if rewrite { row("Rewrites can change meaning. Check Recent.", in: editing) }
            row("Transcribe While Speaking", #selector(toggleLive), in: editing).state =
              liveEnabled ? .on : .off
            row("Sends audio to your server before release", in: editing)
          }
        }
      } else if Corrections.modelAvailable {
        row("On-Device Self-Corrections", #selector(toggleModel), in: editing).state =
          modelEnabled ? .on : .off
      }
      editing.addItem(.separator())
      row("Formatted and Casual only", in: editing)
      row("Nearby names stay on this Mac", in: editing)
    }
    let langs = [("", "Automatic"), ("en", "English"), ("nl", "Nederlands"), ("el", "Ελληνικά")]
    let sub = NSMenu()
    row("Language • " + (langs.first(where: { $0.0 == language })?.1 ?? "Automatic"), in: options).submenu = sub
    for (code, title) in langs {
      let choice = row(title, #selector(changeLanguage(_:)), in: sub)
      choice.representedObject = code
      choice.state = code == language ? .on : .off
    }
    let microphones = NSMenu()
    let selected = Microphone.selected(inputSelection, devices: inputs)
    row("Mic • " + (selected?.name ?? "Unavailable"), in: options).submenu = microphones
    for (code, title) in [("auto", "Automatic"), ("system", "System Default")]
      + inputs.map({ ($0.id, $0.name) })
    {
      let choice = row(title, #selector(changeMic(_:)), in: microphones)
      choice.representedObject = code
      choice.state = inputSelection == code ? .on : .off
    }
    microphones.addItem(.separator())
    row("Automatic prefers the built-in mic over Bluetooth", in: microphones)
    let engines = NSMenu()
    row(engineName(route, current: true), in: options).submenu = engines
    #if LOGIOS_UNIFIED
    if route == .mac && !Transcriber.offlineReady {
      row("Set Up Whisper…", #selector(openDictation), in: engines)
    }
    if route == .dashboard { row(prefs.string(forKey: "speechProvider") ?? "", in: engines) }
    #endif
    for option in Transcriber.Route.allCases {
      #if LOGIOS_UNIFIED
      if option == .connected && !hub.dashboard.remoteVisible { continue }
      #endif
      let choice = row(engineName(option), #selector(changeRoute(_:)), in: engines)
      choice.representedObject = option.rawValue
      choice.state = route == option ? .on : .off
    }
    if route.usesPair {
      let models = NSMenu()
      row("Cohere Transcribe 2 • " + (accurate ? "2B" : "Nano"), in: options).submenu = models
      for (large, title) in [(false, "Nano"), (true, "2B")] {
        let choice = row(title, #selector(changeModel(_:)), in: models)
        choice.representedObject = large
        choice.state = large == accurate ? .on : .off
      }
    }
    #if !LOGIOS_UNIFIED
    menu.addItem(.separator())
    let shortcuts = NSMenu()
    row("Shortcuts").submenu = shortcuts
    row("Hold Fn to Dictate", #selector(toggleFn), in: shortcuts).state = fnEnabled ? .on : .off
    if fnEnabled && (flowRunning || prefs.bool(forKey: "shareFn")) {
      row("Use Fn While Flow Is Open", #selector(toggleSharing), in: shortcuts).state =
        prefs.bool(forKey: "shareFn") ? .on : .off
    }
    if fnEnabled { row("Keyboard Settings…", #selector(keyboardSettings), in: shortcuts) }
    row("Paste Automatically", #selector(togglePaste)).state =
      pasteEnabled ? (canPaste ? .on : .mixed) : .off
    if AVCaptureDevice.authorizationStatus(for: .audio) == .denied {
      row("Open Microphone Settings…", #selector(micSettings))
    }
    #endif
    options.addItem(.separator())
    let testing = NSMenu()
    row(samples.enabled ? "Test Samples • On" : "Test Samples • Off", in: options).submenu = testing
    row("Save Audio and Transcripts", #selector(toggleSamples), in: testing).state =
      samples.enabled ? .on : .off
    row("On this Mac only · Keep 7 days · 512 MB", in: testing)
    if samples.enabled {
      let deadline = Date(timeIntervalSince1970: prefs.double(forKey: TestSamples.deadline))
      row("Stops " + deadline.formatted(date: .abbreviated, time: .shortened), in: testing)
    } else {
      row("Saving stops automatically after 7 days", in: testing)
    }
    if let warning = samples.warning { row(warning, in: testing) }
    testing.addItem(.separator())
    let exists = FileManager.default.fileExists(atPath: samples.directory.path)
    row("Show in Finder", #selector(showSamples), in: testing).isEnabled = exists
    row("Delete Saved Samples…", #selector(clearSamples), in: testing).isEnabled = exists
    #if LOGIOS_UNIFIED
    menu.addItem(.separator())
    hub.addSettings(to: menu)
    menu.addItem(.separator())
    row("Quit Logios", #selector(quit))
    #else
    row("Quit Logios Dictation", #selector(quit))
    #endif
  }
  @objc nonisolated private func refreshInputs(_ notification: Notification) {
    Task { @MainActor in
      self.inputs = Microphone.list()
      #if LOGIOS_UNIFIED
      self.hub.objectWillChange.send()
      #endif
      if let rec = self.recorder, !self.inputs.contains(where: { $0.id == rec.microphone.id }) {
        self.finish(interrupted: true)
      }
    }
  }
  @objc private func changeMic(_ item: NSMenuItem) {
    prefs.set(item.representedObject, forKey: "microphone")
  }
  @objc private func toggleRewrite() { prefs.set(!rewrite, forKey: "rewriteDictation") }
  @objc private func toggleSamples() { samples.setEnabled(!samples.enabled) }
  @objc private func showSamples() { NSWorkspace.shared.open(samples.directory) }
  @objc private func clearSamples() {
    let alert = NSAlert()
    alert.messageText = "Delete all saved test samples?"
    alert.informativeText =
      "This permanently removes test recordings, transcripts and drafts from this Mac. Recent and your dictionary stay unchanged."
    alert.addButton(withTitle: "Cancel")
    alert.addButton(withTitle: "Delete").hasDestructiveAction = true
    guard alert.runModal() == .alertSecondButtonReturn else { return }
    do { try samples.clear() } catch { NSApp.presentError(error) }
  }
  @objc private func toggleContext() { prefs.set(contextual, forKey: "disableContext") }
  @objc private func toggleNearby() { prefs.set(!nearby, forKey: "nearbyIdentifiers") }
  @objc private func toggleLive() {
    prefs.set(!liveEnabled, forKey: "transcribeWhileSpeaking")
    if !liveEnabled { cancelDraft() }
  }
  @objc private func togglePunctuation() { prefs.set(punctuate, forKey: "disablePunctuation") }
  @objc private func toggleModel() { prefs.set(modelEnabled, forKey: correctionKey) }
  @objc private func changeLanguage(_ item: NSMenuItem) {
    prefs.set(item.representedObject, forKey: "language")
  }
  #if LOGIOS_UNIFIED
  @objc private func openDictation() { hub.open(.dictation) }
  #endif
  func engineName(_ engine: Transcriber.Route, current: Bool = false) -> String {
    #if LOGIOS_UNIFIED
    if engine == .connected {
      let host = current ? prefs.string(forKey: "dictationHost") ?? "" : hub.dashboard.speechHost
      if !host.isEmpty { return "Whisper on " + host }
    }
    return engine.title
    #else
    return engine.rawValue
    #endif
  }
  @objc private func changeRoute(_ item: NSMenuItem) {
    if let value = item.representedObject as? String, let route = Transcriber.Route(rawValue: value) { selectEngine(route) }
  }
  func selectEngine(_ engine: Transcriber.Route) {
    guard recorder == nil, task == nil else { return }
    #if LOGIOS_UNIFIED
    if engine == .connected {
      let dashboard = hub.dashboard
      let host = dashboard.speechHost
      guard !host.isEmpty else { hub.open(.dictation); return }
      Task {
        guard let service = try? await dashboard.speechStatus(), service.running, service.supportsShortcut,
          dashboard.speechHost == host else {
          guard dashboard.speechHost == host else { return }
          hub.open(.dictation)
          let alert = NSAlert()
          alert.messageText = "Whisper is unavailable on " + host
          alert.informativeText = "Check that the dashboard is up to date and its built-in Whisper service is running."
          alert.runModal()
          return
        }
        let alert = NSAlert()
        alert.messageText = "Use Whisper on " + host + "?"
        alert.informativeText = "Logios will send Mac dictation recordings to this server through its private connection. Dictation stops when the server disconnects."
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Use Server")
        if alert.runModal() == .alertSecondButtonReturn, !busy, dashboard.speechHost == host {
          prefs.set(host, forKey: "dictationHost")
          prefs.set(engine.rawValue, forKey: "route")
          hub.objectWillChange.send()
        }
      }
      return
    }
    if engine == .dashboard {
      Task {
        guard let url = try? await Companion.bundled.speechProvider() else {
          let alert = NSAlert()
          alert.messageText = "No speech service on this Mac"
          alert.informativeText = "Connect a speech service on this Mac’s dashboard, then select it here. A server dashboard has its own settings."
          alert.addButton(withTitle: "Open Dictation Settings")
          alert.addButton(withTitle: "Cancel")
          if alert.runModal() == .alertFirstButtonReturn { hub.dashboard.openLocal(.speech) }
          return
        }
        let alert = NSAlert()
        alert.messageText = "Use this dictation service?"
        alert.informativeText = "Each recording will be sent to \(url) for transcription until you switch modes."
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Use Service")
        if alert.runModal() == .alertSecondButtonReturn, recorder == nil, task == nil {
          prefs.set(url, forKey: "speechProvider")
          prefs.set(Transcriber.Route.dashboard.rawValue, forKey: "route")
          hub.objectWillChange.send()
        }
      }
      return
    }
    #endif
    prefs.set(engine.rawValue, forKey: "route")
    #if LOGIOS_UNIFIED
    hub.objectWillChange.send()
    #endif
  }
  @objc private func changeStyle(_ item: NSMenuItem) {
    prefs.set(item.title, forKey: "writingStyle")
  }
  @objc private func toggleFn() {
    prefs.set(fnEnabled, forKey: "disableFn")
    refreshShortcuts()
  }
  @objc func toggleSharing() {
    prefs.set(!prefs.bool(forKey: "shareFn"), forKey: "shareFn")
    refreshShortcuts()
  }
  @objc func keyboardSettings() {
    NSWorkspace.shared.open(
      URL(string: "x-apple.systempreferences:com.apple.Keyboard-Settings.extension")!)
  }
  @objc private func copyOriginal() {
    Insertion.copy(unformatted)
    hud.show("Original copied", "doc.on.doc", duration: 1)
  }
  @objc func openLibrary() { library.show() }
  @objc private func changeAppStyle(_ item: NSMenuItem) {
    if let id = item.representedObject as? String {
      prefs.set(WritingStyle(rawValue: item.title)?.rawValue, forKey: "style." + id)
    }
  }
  @objc private func changeModel(_ item: NSMenuItem) {
    prefs.set(item.representedObject, forKey: "accurate")
  }
  @objc private func togglePaste() {
    prefs.set(pasteEnabled, forKey: "copyOnly")
    if pasteEnabled && !canPaste { authorizePaste() }
  }
  @objc private func authorizePaste() {
    prefs.set(false, forKey: "copyOnly")
    showAccessibility()
  }
  func showAccessibility() {
    requestPasteAccess()
    if !canPaste {
      NSWorkspace.shared.open(
        URL(
          string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
    }
  }
  func requestPasteAccess() {
    let prompt = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    if AXIsProcessTrustedWithOptions([prompt: true] as CFDictionary)
      && !CGPreflightPostEventAccess()
    {
      _ = CGRequestPostEventAccess()
    }
  }
  @objc func micSettings() {
    NSWorkspace.shared.open(
      URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")!)
  }
  @objc private func copyLast() {
    Insertion.copy(last)
    hud.show("Copied", "doc.on.doc", duration: 1)
  }
  @objc private func quit() { NSApp.terminate(nil) }

  private func key(_ id: UInt32, _ down: Bool) {
    if id == 2 {
      if down { cancel() }
      return
    }
    #if LOGIOS_UNIFIED
    guard let action = bindings.handle(id, down: down) else { return }
    if action != .dictate {
      if down {
        switch action {
        case .dictionary: openLibrary()
        case .dashboard: hub.show()
        case .proofread: hub.proofread()
        case .improve: hub.improve()
        case .dictate: break
        }
      }
      return
    }
    #endif
    let now = ProcessInfo.processInfo.systemUptime
    if down {
      if gesture.press(now, active: recorder != nil) { toggle() }
    } else if gesture.release(now), recorder != nil {
      finish()
    }
  }

  @objc private func toggle() {
    guard task == nil else { return }
    if recorder != nil {
      finish()
      return
    }
    #if LOGIOS_UNIFIED
    guard bindings.recording == nil else { return }
    if (route == .mac && !Transcriber.offlineReady)
      || (route.usesPair && (route == .server || !Transcriber.offlineReady) && (try? Connection.load()) == nil)
      || (route == .connected && (hub.dashboard.stackBoard == nil || prefs.string(forKey: "dictationHost") != hub.dashboard.stackName))
      || (route == .dashboard && prefs.string(forKey: "speechProvider") == nil) {
      hub.open(.dictation)
      return
    }
    #endif
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .audio) { granted in
        DispatchQueue.main.async {
          #if !LOGIOS_UNIFIED
          if granted { self.offerPasteAccess() }
          #endif
          self.hud.show(
            granted
              ? "Ready • \(self.keyHint)"
              : "Microphone access needed", "mic", duration: 3)
        }
      }
    case .authorized: start()
    default: micSettings()
    }
  }

  private func start() {
    original = Insertion.Target(readFocus: pasteEnabled)
    guard !Insertion.secureField(original?.field) else {
      hud.show("Secure field", "lock", duration: 2)
      return
    }
    guard let mic = Microphone.selected(inputSelection, devices: inputs) else {
      hud.show("Select a microphone in the menu", "mic.slash", duration: 3)
      return
    }
    do {
      let rec = try Capture(mic)
      try rec.start()
      recorder = rec
      recordingSession = samples.session
      let pair = route.usesPair ? ((try? Connection.load().identifier) ?? "unpaired") : nil
      plan = RecordingPlan(
        route: route, pair: pair, provider: prefs.string(forKey: "speechProvider") ?? "",
        host: prefs.string(forKey: "dictationHost") ?? "",
        editor: modelEnabled ? pairedEditor : nil, automatic: pasteEnabled)
      #if LOGIOS_UNIFIED
      if route == .connected { plan?.board = hub.dashboard.stackBoard }
      #endif
      // Hide server model startup behind speech, without sending microphone data.
      let now = ProcessInfo.processInfo.systemUptime
      let writing = appStyle(original?.app?.bundleIdentifier) ?? style
      if contextual, punctuate, modelEnabled, route.usesPair,
        EnglishContext.supported(style: writing, language: language),
        let server = pairedEditor
      {
        if liveEnabled { liveDraft = LiveDraft(server: server, accurate: accurate, expectedPair: pair) }
        if now - lastWarmUp > 240 {
          lastWarmUp = now
          Task { await server.warmUp() }
        }
      }
      hud.show("Starting…", "mic.fill", recording: true)
      appearance()
      let meterTimer = Timer(timeInterval: 0.065, repeats: true) { [weak self] _ in
        MainActor.assumeIsolated { self?.meter() }
      }
      timer = meterTimer
      RunLoop.main.add(meterTimer, forMode: .common)
    } catch {
      hud.show("Check your microphone", "mic.slash", duration: 3)
    }
  }

  private func meter() {
    guard let rec = recorder else { return }
    let stats = rec.meter
    if stats.failed || (stats.seconds == 0 && rec.elapsed > 3) || rec.elapsed - stats.seconds > 4 {
      if stats.seconds >= 0.15 {
        finish(interrupted: true)
      } else {
        discard(silent: true)
        hud.show("Microphone interrupted", "mic.slash", duration: 3)
      }
      return
    }
    if stats.seconds >= 295 || rec.elapsed >= 295 {
      finish()
      return
    }
    guard stats.seconds > 0 else { return }
    if let liveDraft {
      let writing = appStyle(original?.app?.bundleIdentifier) ?? style
      if liveEnabled, contextual, punctuate, !prefs.bool(forKey: "disableServerModel"),
        route.usesPair, route == plan?.route, accurate == liveDraft.accurate,
        EnglishContext.supported(style: writing, language: language)
      {
        liveDraft.update(seconds: stats.seconds) { rec.snapshot() }
      } else {
        cancelDraft()
      }
    }
    let seconds = Int(stats.seconds)
    let power = max(0, min(1, (20 * log10(max(stats.level, 0.000001)) + 60) / 46))
    hud.samples = Array(hud.samples.dropFirst()) + [CGFloat(power)]
    hud.text = String(format: "%d:%02d", seconds / 60, seconds % 60)
  }

  private func cancelDraft() {
    liveDraft?.cancel()
    liveDraft = nil
  }

  private func stop() -> VoiceBuffer? {
    cancelDraft()
    fnSession = false
    timer?.invalidate()
    let capture = recorder
    recorder = nil
    recordingSession = nil
    plan = nil
    original = nil
    return capture?.stop()
  }
  @objc private func cancel() { discard(silent: false) }
  private func discard(silent: Bool) {
    task?.cancel()
    task = nil
    _ = stop()
    appearance()
    if silent { hud.hide() } else { hud.show("Cancelled", "xmark", duration: 0.85) }
  }
  func applicationWillTerminate(_ notification: Notification) {
    #if LOGIOS_UNIFIED
    bindings.stop()
    hub.stop()
    #endif
    functionMonitor.enable(false)
    Insertion.restorePending()
    task?.cancel()
    _ = stop()
  }

  // Generated test audio and microphone recordings must use the same destination.
  func transcribe(
    _ wav: Data, file: URL, language: String, clean: Bool, route: Transcriber.Route, accurate: Bool,
    expectedPair: String? = nil, expectedProvider: String? = nil, expectedHost: String? = nil
  ) async throws -> ResultText {
    #if LOGIOS_UNIFIED
    if route == .connected {
      return try await hub.dashboard.dictate(
        wav, language: language, host: expectedHost ?? prefs.string(forKey: "dictationHost"))
    }
    #endif
    return try await Transcriber.transcribe(
      file, recording: wav, language: language, clean: clean, route: route, accurate: accurate,
      expectedPair: expectedPair, expectedProvider: expectedProvider)
  }

  private func finish(interrupted: Bool = false) {
    guard let rec = recorder else { return }
    let microphone = rec.microphone.name
    let partial = interrupted || rec.meter.failed
    let session = recordingSession
    let preview = liveDraft?.ready
    let original = self.original
    let started = plan
    guard let audio = stop() else { return }
    guard let started, started.route == route else {
      appearance()
      hud.show("Dictation destination changed • try again", "lock", duration: 3)
      return
    }
    guard audio.seconds >= 0.15, audio.peak > 41 else {
      appearance()
      hud.show("No speech detected", "mic.slash", duration: 1.5)
      return
    }
    hud.show("Transcribing", "waveform")
    let style = appStyle(original?.app?.bundleIdentifier) ?? self.style
    let url = Self.recordings.appendingPathComponent(UUID().uuidString + ".wav")
    task = Task { @MainActor [language, style, route, accurate, original] in
      let start = ProcessInfo.processInfo.systemUptime
      let wav = audio.wav()
      var sample = TestSample(
        recorded: Date(), audio: wav, duration: audio.seconds, language: language,
        style: style.rawValue,
        version: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
          ?? "dev")
      defer {
        if session != nil, !partial, sample.status != nil {
          self.samples.save(sample, session: session)
        }
      }
      do {
        guard self.route == started.route else { throw DictationError.setup }
        #if LOGIOS_UNIFIED
        if route == .connected {
          guard let board = started.board, board === self.hub.dashboard.stackBoard,
            started.host == prefs.string(forKey: "dictationHost") else { throw DictationError.unreachable }
        }
        #endif
        let r = try await self.transcribe(
          wav, file: url, language: language, clean: style.serverCleanup(language: language),
          route: route, accurate: accurate, expectedPair: started.pair,
          expectedProvider: started.provider, expectedHost: started.host)
        guard !Task.isCancelled else { return }
        let recognized = ProcessInfo.processInfo.systemUptime
        let editor = self.route == started.route && pairedEditor?.host == started.editor?.host
          ? started.editor : nil
        let engine = EditingEngine.select(server: editor, localTranscript: r.local)
        var context: EnglishContext?
        if self.contextual && !partial && EnglishContext.supported(style: style, language: language)
        {
          context = EnglishContext(
            appID: original?.app?.bundleIdentifier ?? "",
            identifiers: self.pasteEnabled && self.nearby ? Insertion.identifiers(at: original) : [],
            engine: self.modelEnabled ? engine : .rules, punctuate: self.punctuate,
            preview: preview, rewrite: self.rewrite
          )
        }
        let review = await library.vocabulary.review(
          r.text, style: style, language: language, context: context)
        guard !Task.isCancelled else { return }
        let edited = review.text
        let text = library.vocabulary.apply(edited, style: style)
        #if LOGIOS_UNIFIED
        let recognizer = r.local ? "Whisper · Mac" : route == .dashboard ? "Dashboard service" : route == .connected ? "Server Whisper" : (accurate ? "Cohere 2B" : "Cohere Nano")
        #else
        let recognizer = r.local ? "Whisper · Mac" : (accurate ? "Cohere 2B" : "Cohere Nano")
        #endif
        if session != nil {
          sample.recognizer = recognizer
          sample.transcript = r.text
          sample.editor = context?.engine.isServer == true ? ServerEditor.model : nil
          sample.draft = review.proposal
          if library.vocabulary.expansion(edited) == nil { sample.output = text }
          sample.status = review.summary
          sample.recognitionMS = Int((recognized - start) * 1000)
          sample.editingMS = Int((ProcessInfo.processInfo.systemUptime - recognized) * 1000)
        }
        library.record(
          DictationResult(
            raw: r.text, text: text, style: style,
            source: recognizer,
            edited: edited == r.text ? nil : edited, input: microphone, duration: audio.seconds,
            language: language, engine: engine, reviewStatus: review.summary))
        if partial {
          self.hud.show("Mic interrupted • check Recent", "mic.slash", duration: 4)
          self.task = nil
          self.appearance()
          return
        }
        let message = await Insertion.deliver(
          text, to: original, automatic: started.automatic && self.pasteEnabled,
          formatted: style == .formatted || style == .casual)
        guard !Task.isCancelled else { return }
        let success = message == "Pasted" || message == "Inserted"
        let needsAccess = self.pasteEnabled && !self.canPaste && message.hasPrefix("Copied")
        let title = needsAccess ? "Copied • Check Accessibility" : message
        self.hud.show(
          title + (r.local ? " • Mac" : ""), success ? "checkmark" : "doc.on.doc",
          duration: success ? 0.7 : 2.4)
      } catch {
        guard !Task.isCancelled else { return }
        let failure = error as? DictationError ?? .failed
        sample.status = failure.rawValue
        var message = failure.rawValue
        #if LOGIOS_UNIFIED
        if route.usesPair && failure == .unreachable {
          message = "Cohere unavailable • Check Dictation"
        }
        #endif
        self.hud.show(message, "exclamationmark.triangle", duration: 3)
      }
      self.task = nil
      self.appearance()
    }
    appearance()
  }
}
