import AppKit
@preconcurrency import ApplicationServices
import BouncerCore
import FoundationModels
import SwiftUI

@MainActor
final class MacHub: NSObject, ObservableObject, NSWindowDelegate {
  unowned let owner: Dictation
  let dashboard: Dashboard
  private(set) var settingsWindow: NSWindow?
  @Published var pane: MacPane = .shortcuts {
    didSet { if pane != oldValue { owner.bindings.cancel() } }
  }

  init(_ owner: Dictation, dashboard: Dashboard = Dashboard(.bundled)) {
    self.owner = owner
    self.dashboard = dashboard
    super.init()
    dashboard.hub = self
  }

  func open(_ section: MacPane) {
    pane = section
    settings()
  }

  @objc func shortcuts() { open(.shortcuts) }
  @objc func machines() { open(.machines) }
  @objc func settings() {
    if settingsWindow == nil {
      let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 760, height: 635),
        styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
      panel.title = "Logios Settings"
      panel.appearance = NSAppearance(named: .darkAqua)
      panel.backgroundColor = .black
      panel.isReleasedWhenClosed = false
      panel.isRestorable = false
      let host = NSHostingView(rootView: MacSettings(hub: self, keys: owner.bindings))
      host.sizingOptions = []
      panel.contentView = host
      panel.contentMinSize = NSSize(width: 396, height: 400)
      panel.delegate = self
      panel.center()
      #if !LOGIOS_TEST
      panel.setFrameAutosaveName("MacSettings")
      #endif
      settingsWindow = panel
    }
    guard let settingsWindow else { return }
    Dashboard.present(settingsWindow)
  }

  func windowDidBecomeKey(_ notification: Notification) {
    owner.refreshShortcuts()
    objectWillChange.send()
  }

  func windowDidResignKey(_ notification: Notification) { owner.bindings.cancel() }
  func windowWillClose(_ notification: Notification) { owner.bindings.cancel() }

  @objc func guide() {
    if let url = Bundle.main.url(forResource: "Logios guide", withExtension: "md") {
      let editor = URL(fileURLWithPath: "/System/Applications/TextEdit.app")
      NSWorkspace.shared.open([url], withApplicationAt: editor, configuration: NSWorkspace.OpenConfiguration(), completionHandler: nil)
    }
  }

  private lazy var apple = OnDeviceModel()
  @Published private(set) var selected: WritingModel?
  private var review: NSPanel?
  private var coordinator: ProofreadingCoordinator?
  @Published private(set) var loading = false
  private var dismissal: Task<Void, Never>?

  func start() {
    dashboard.show()
  }

  func stop() {
    coordinator?.cancel()
    dashboard.stop()
  }

  @objc func show() { dashboard.show() }
  @objc func setup() { dashboard.showSetup() }
  @objc func signIn() { dashboard.signIn() }

  func addSettings(to menu: NSMenu) {
    for (name, action, icon) in [
      ("Keyboard Shortcuts…", #selector(shortcuts), "keyboard"),
      ("Settings…", #selector(settings), "gearshape"),
    ] {
      let item = menu.addItem(withTitle: name, action: action, keyEquivalent: "")
      item.target = self
      item.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
    }
  }

  func populate(_ menu: NSMenu) {
    @discardableResult
    func row(_ title: String, _ action: Selector?, in parent: NSMenu) -> NSMenuItem {
      let item = parent.addItem(withTitle: title, action: action, keyEquivalent: "")
      item.target = self
      return item
    }
    row(owner.bindings.title(.dashboard), #selector(show), in: menu).image =
      NSImage(systemSymbolName: "macwindow", accessibilityDescription: nil)
    row("Machines…", #selector(machines), in: menu)
    row("Set Up Logios…", #selector(setup), in: menu)
    row("Sign In to Dashboard", #selector(signIn), in: menu)
    menu.addItem(.separator())
    row("Typo Bouncer", nil, in: menu)
    if coordinator?.working == true {
      row("Cancel Proofreading", #selector(cancel), in: menu)
    } else {
      row(
        owner.bindings.title(.proofread),
        #selector(proofread), in: menu)
      row(owner.bindings.title(.improve), #selector(improve), in: menu)
    }
    let models = NSMenu()
    row("Writing Model · " + (selected?.label ?? "This Mac"), nil, in: menu).submenu = models
    row("Apple Intelligence on This Mac", #selector(useApple), in: models).state =
      selected == nil ? .on : .off
    if let selected { row(selected.url, nil, in: models) }
    row(
      loading ? "Looking for models…" : "Choose Logios Model…",
      loading ? nil : #selector(choose), in: models)
    menu.addItem(.separator())
    row("Dictation", nil, in: menu)
  }

  @objc func useApple() { selected = nil }

  @objc func choose() {
    guard !loading else { return }
    loading = true
    Task {
      defer { loading = false }
      let choices = (try? await dashboard.companion.models()) ?? []
      let alert = NSAlert()
      NSApp.activate()
      if choices.isEmpty {
        alert.messageText = "No writing models available"
        alert.informativeText =
          "Connect Ollama, an OpenAI-compatible provider or a ChatGPT plan in Settings → AI defaults."
        alert.runModal()
        return
      }
      alert.messageText = "Choose a writing model"
      alert.informativeText =
        "Until you quit or switch back to This Mac, each proofreading request sends the selected text to the provider below. Check the address and its privacy policy first."
      let picker = NSPopUpButton(frame: NSRect(x: 0, y: 0, width: 400, height: 28))
      for model in choices { picker.addItem(withTitle: model.label + " · " + model.url) }
      alert.accessoryView = picker
      alert.addButton(withTitle: "Cancel")
      alert.addButton(withTitle: "Continue")
      if alert.runModal() == .alertSecondButtonReturn,
        choices.indices.contains(picker.indexOfSelectedItem)
      {
        let model = choices[picker.indexOfSelectedItem]
        let confirm = NSAlert()
        confirm.messageText = "Use \(model.label) for this session?"
        confirm.informativeText = (model.id.hasPrefix("chatgpt:") ? "Using ChatGPT plan. " : "") + "Selected text will be sent to\n\(model.url)"
        confirm.addButton(withTitle: "Cancel")
        confirm.addButton(withTitle: "Allow")
        if confirm.runModal() == .alertSecondButtonReturn { selected = model }
      }
    }
  }

  @objc func proofread() { begin(.proofread) }
  @objc func improve() { begin(.improveSentences) }
  @objc private func cancel() { coordinator?.cancel() }

  private func begin(_ command: Command) {
    guard owner.bindings.recording == nil, coordinator?.working != true, coordinator?.applying != true,
      let source = NSWorkspace.shared.frontmostApplication
    else { return }
    guard AXIsProcessTrusted() else {
      let prompt = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
      _ = AXIsProcessTrustedWithOptions([prompt: true] as CFDictionary)
      return
    }
    dismissal?.cancel()
    coordinator?.cancel()
    let service: any ProofreadingService
    if let selected {
      service = ServerProofreader(companion: dashboard.companion, model: selected)
    } else {
      service = apple
    }
    let active = ProofreadingCoordinator(service: service, timeout: selected == nil ? nil : 40)
    coordinator = active
    active.changed = { [weak self, weak active] in
      if let self, let active, self.coordinator === active { self.present(active) }
    }
    if selected == nil {
      let status = ModelStatus.current(.default)
      if status != .ready {
        active.modelMessage(status, command: command, mode: .off)
        return
      }
    }
    active.proofreadSelection(
      pid: source.processIdentifier, limit: SelectionPolicy.defaultLimit,
      command: command, mode: .off, appName: source.localizedName)
  }

  private func present(_ active: ProofreadingCoordinator) {
    if active.applying { return }
    guard let status = active.correctionStatus else {
      review?.orderOut(nil)
      review = nil
      coordinator = nil
      return
    }
    let busy = active.working
    let size = NSSize(
      width: 472, height: busy ? 70 : IslandReviewView.preferredHeight(for: active, width: 440) + 32
    )
    let panel =
      review
      ?? NSPanel(
        contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
        backing: .buffered, defer: false)
    panel.isFloatingPanel = true
    panel.hidesOnDeactivate = false
    panel.isReleasedWhenClosed = false
    panel.level = .floating
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = true
    let content = Group {
      if busy {
        HStack {
          ProgressView().controlSize(.small)
          Text("Checking with " + (selected?.label ?? "Apple Intelligence")).lineLimit(1)
          Spacer()
          Button("Cancel") { active.cancel() }
        }
      } else {
        IslandReviewView(
          coordinator: active, focus: ReviewFocusState(),
          apply: { active.apply() }, collapse: { active.cancel() })
      }
    }.padding(16).background(Color(white: 0.1), in: RoundedRectangle(cornerRadius: 18))
      .environment(\.colorScheme, .dark)
    panel.contentView = NSHostingView(rootView: content)
    let screen =
      NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main
    let rect = screen?.visibleFrame ?? .zero
    panel.setFrame(
      NSRect(
        x: rect.maxX - size.width - 18, y: rect.maxY - size.height - 18,
        width: size.width, height: size.height), display: true)
    panel.orderFrontRegardless()
    review = panel
    dismissal?.cancel()
    dismissal = Task { [weak active] in
      try? await Task.sleep(for: .seconds(status.completed ? 4 : 90))
      if !Task.isCancelled { active?.cancel() }
    }
  }
}
