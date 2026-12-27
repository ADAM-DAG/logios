import AppKit
@preconcurrency import ApplicationServices
import BouncerCore
import FoundationModels
import SwiftUI

@MainActor
final class MacHub: NSObject {
  private let dashboard = Dashboard(.bundled)
  private lazy var shortcut = GlobalHotkey { [weak self] in self?.proofread() }
  private lazy var apple = OnDeviceModel()
  private var registered = false
  private var selected: WritingModel?
  private var review: NSPanel?
  private var coordinator: ProofreadingCoordinator?
  private var loading = false
  private var dismissal: Task<Void, Never>?

  func start() {
    registered = shortcut.register(.proofread)
    dashboard.show()
  }

  func stop() {
    shortcut.unregister()
    coordinator?.cancel()
    dashboard.stop()
  }

  @objc func show() { dashboard.show() }
  @objc private func setup() { dashboard.showSetup() }
  @objc private func signIn() { dashboard.signIn() }

  func populate(_ menu: NSMenu) {
    @discardableResult
    func row(_ title: String, _ action: Selector?, in parent: NSMenu) -> NSMenuItem {
      let item = parent.addItem(withTitle: title, action: action, keyEquivalent: "")
      item.target = self
      return item
    }
    row("Open Dashboard", #selector(show), in: menu)
    row("Set Up Logios…", #selector(setup), in: menu)
    row("Sign In to Dashboard", #selector(signIn), in: menu)
    menu.addItem(.separator())
    row("Typo Bouncer", nil, in: menu)
    if coordinator?.working == true {
      row("Cancel Proofreading", #selector(cancel), in: menu)
    } else {
      row(
        registered ? "Proofread Selection    ⌃⌘G" : "Proofread Selection",
        #selector(proofread), in: menu)
      row("Improve Sentences", #selector(improve), in: menu)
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

  @objc private func useApple() { selected = nil }

  @objc private func choose() {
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

  @objc private func proofread() { begin(.proofread) }
  @objc private func improve() { begin(.improveSentences) }
  @objc private func cancel() { coordinator?.cancel() }

  private func begin(_ command: Command) {
    guard coordinator?.working != true, coordinator?.applying != true,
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
