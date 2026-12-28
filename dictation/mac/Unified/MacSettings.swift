import AVFoundation
import AppKit
import FoundationModels
import SwiftUI
import UniformTypeIdentifiers

enum MacPane: String, CaseIterable, Identifiable {
  case dictation = "Dictation"
  case shortcuts = "Shortcuts"
  case writing = "Proofreading"
  case permissions = "Permissions"
  case machines = "Machines & Stats"
  case general = "General"
  case services = "Services"
  case models = "AI defaults"
  case hermes = "Hermes model"
  case access = "Chat access"
  case preferences = "Preferences"

  var destination: String? {
    switch self {
    case .services: "services"
    case .models: "models"
    case .access: "access"
    case .preferences: "preferences"
    default: nil
    }
  }

  var id: Self { self }
  var symbol: String {
    switch self {
    case .shortcuts: "keyboard"
    case .dictation: "mic"
    case .writing: "text.badge.checkmark"
    case .permissions: "hand.raised"
    case .machines: "desktopcomputer"
    case .general: "gearshape"
    case .services: "square.grid.2x2"
    case .models: "slider.horizontal.3"
    case .hermes: "cpu"
    case .access: "checkmark.shield"
    case .preferences: "switch.2"
    }
  }
}

struct MacSettings: View {
  @ObservedObject var hub: MacHub
  @ObservedObject var keys: MacShortcuts
  @ObservedObject var dashboard: Dashboard
  static let sidebarWidth: CGFloat = 209
  static let compactWidth: CGFloat = 680
  static let pickerHeight: CGFloat = 54
  private var app: Dictation { hub.owner }
  private var prefs: UserDefaults { app.prefs }

  private var sections: [(String, [MacPane])] {
    let local = MacPane.allCases.filter { $0.destination == nil && $0 != .hermes }
    let board = MacPane.allCases.filter {
      $0.destination != nil || ($0 == .hermes && dashboard.remoteVisible && !dashboard.connectedHost.isEmpty)
    }
    return [("This Mac", local), ("Dashboard", dashboard.localBoard == nil ? [] : board)]
  }

  private var selection: Binding<MacPane> {
    Binding(get: { hub.pane }, set: { hub.open($0) })
  }

  var body: some View {
    GeometryReader { geo in
      let compact = geo.size.width < Self.compactWidth
      HStack(spacing: 0) {
        if !compact {
          ScrollView {
            VStack(alignment: .leading, spacing: 3) {
              Text("Settings").font(.title2.bold()).padding(.horizontal, 12).padding(.bottom, 3)
              ForEach(sections, id: \.0) { group, panes in
                if !panes.isEmpty {
                  Text(group).font(.callout.weight(.medium)).foregroundStyle(.secondary)
                    .padding(.leading, 12).padding(.top, 16).padding(.bottom, 3)
                  ForEach(panes) { pane in
                    let active = hub.pane == pane
                    Button {
                      hub.open(pane)
                    } label: {
                      HStack(spacing: 10) {
                        Image(systemName: pane.symbol).frame(width: 19)
                        Text(pane.rawValue).fontWeight(active ? .semibold : .regular)
                      }
                      .foregroundStyle(.white.opacity(active ? 0.96 : 0.74))
                      .padding(.horizontal, 12).frame(
                        maxWidth: .infinity, minHeight: 34, alignment: .leading
                      )
                      .background(
                        .white.opacity(active ? 0.12 : 0), in: RoundedRectangle(cornerRadius: 10)
                      )
                      .contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityAddTraits(active ? .isSelected : [])
                  }
                }
              }
            }.padding(.horizontal, 12).padding(.vertical, 22)
          }.frame(width: Self.sidebarWidth - 1).background(Color(white: 0.065))
          Divider()
        }
        VStack(alignment: .leading, spacing: 0) {
          if compact {
            Picker("Settings", selection: selection) {
              ForEach(sections, id: \.0) { group, panes in
                Section(group) {
                  ForEach(panes) { pane in
                    Label(pane.rawValue, systemImage: pane.symbol).tag(pane)
                  }
                }
              }
            }.controlSize(.large).padding(.horizontal, 16).frame(height: Self.pickerHeight)
          }
          if hub.pane.destination == nil {
            if !compact {
              Text(hub.pane.rawValue).font(.title2.bold()).padding(.top, 22).padding(.leading, 22)
            }
            Form {
              switch hub.pane {
              case .shortcuts: shortcuts
              case .dictation: dictation
              case .permissions: permissions
              case .writing: writing
              case .machines: MachineSettings(dashboard: dashboard)
              case .general: general
              case .hermes:
                if dashboard.remoteVisible, !dashboard.connectedHost.isEmpty {
                  HermesModels(host: dashboard.connectedHost, archive: dashboard.archive, home: dashboard.companion.home)
                    .id(dashboard.connectedHost)
                }
              default: EmptyView()
              }
            }.formStyle(.grouped).scrollContentBackground(.hidden).id(hub.pane)
          } else if let board = dashboard.active {
            BoardSettings(board: board, pane: hub.pane).id(hub.pane)
          }
        }.frame(maxWidth: 760, maxHeight: .infinity, alignment: .topLeading)
          .frame(maxWidth: .infinity).background(Color.black)
      }
    }
    .background(Color.black)
    .buttonBorderShape(.capsule)
  }

  private func binding<T>(_ value: T, _ key: String, inverted: Bool = false) -> Binding<T> {
    Binding(
      get: { value },
      set: { newValue in
        hub.objectWillChange.send()
        if inverted, let flag = newValue as? Bool {
          prefs.set(!flag, forKey: key)
        } else {
          prefs.set(newValue, forKey: key)
        }
        if key == "disableFn" || key == "shareFn" { app.refreshShortcuts() }
      })
  }

  @ViewBuilder private func shortcut(_ action: MacAction, label: String? = nil) -> some View {
    let editing = keys.recording == action
    let value = keys.assigned[action]
    let failed = value != nil && keys.live[action] == nil
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(label ?? action.rawValue)
        Spacer()
        Button {
          if editing { keys.cancel() } else { keys.capture(action) }
        } label: {
          Text(editing ? "Press keys…" : value?.display ?? "Record…")
            .monospacedDigit().frame(minWidth: 86)
        }
        .buttonStyle(.bordered).tint(editing ? Color.accentColor : nil)
        .help(editing ? "Cancel recording" : "Record shortcut for " + action.rawValue)
        .accessibilityLabel(
          action.rawValue + ", "
            + (editing ? "Press keys" : value?.display ?? "Record shortcut"))
        Button {
          if editing { keys.cancel() } else { keys.set(action, nil) }
        } label: {
          Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .help(editing ? "Cancel" : "Clear " + action.rawValue)
        .accessibilityLabel(editing ? "Cancel recording" : "Clear " + action.rawValue)
        .disabled(!editing && value == nil).opacity(editing || value != nil ? 1 : 0)
      }
      if editing {
        Text(keys.error ?? "Include ⌃, ⌥ or ⌘. Escape cancels. Delete clears.")
          .font(.callout).foregroundStyle(keys.error == nil ? Color.secondary : .orange)
      } else if failed {
        Label(
          "Unavailable. Quit the other app or choose new keys.",
          systemImage: "exclamationmark.triangle"
        )
        .font(.callout).foregroundStyle(.orange)
      }
    }
  }

  @ViewBuilder private var shortcuts: some View {
    Section {
      ForEach(MacAction.allCases) { action in
        shortcut(action)
      }
      .disabled(app.busy)
    } header: {
      Text("Global shortcuts")
    } footer: {
      Text(
        app.busy
          ? "Finish dictation before changing shortcuts."
          : "Tap Dictate to start and again to stop, or hold the keys while speaking. Escape cancels dictation."
      )
    }
    Section {
      fnControls
    } footer: {
      Text(
        "Fn records only while held. Release to finish. If the globe opens emoji, set its action to Do Nothing in Keyboard settings."
      )
    }
    if let error = keys.error, keys.recording == nil {
      Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
    }
    HStack {
      Button("Keyboard…") { app.keyboardSettings() }.help("Open Keyboard settings in macOS")
      Spacer()
      if keys.live.count != keys.assigned.count {
        Button("Retry") { keys.start() }.disabled(app.busy || keys.recording != nil)
      }
      Button("Restore Defaults") { keys.restore() }
        .disabled(
          app.busy || keys.recording != nil
            || (keys.assigned == MacAction.defaults && keys.live.count == keys.assigned.count))
    }
  }

  @ViewBuilder private var fnControls: some View {
    Toggle("Hold Fn to dictate", isOn: binding(app.fnEnabled, "disableFn", inverted: true))
      .disabled(app.busy || keys.recording != nil)
    if app.fnEnabled {
      if app.flowRunning || prefs.bool(forKey: "shareFn") {
        Toggle(
          "Use Fn while Wispr Flow is open",
          isOn: binding(prefs.bool(forKey: "shareFn"), "shareFn"))
          .disabled(app.busy)
      }
      if app.pausedForFlow {
        Text("Fn is paused while Wispr Flow is open.").foregroundStyle(.secondary)
      } else if keys.recording == nil {
        FunctionCheck(monitor: app.functionMonitor, busy: app.busy)
      }
    }
  }

  private var engineDetail: String {
    switch app.route {
    case .auto: "Tries Cohere on your paired server first. If it fails, Whisper retries on this Mac."
    case .server: "Sends audio to the paired Cohere service. This uses a separate connection from dashboard Whisper."
    case .mac: "Whisper transcribes audio on this Mac, even offline."
    case .dashboard: "Sends audio to the provider configured in this Mac’s dashboard. It may run elsewhere."
    case .connected: "Sends audio to Whisper over the private dashboard connection. Keep that server connected."
    }
  }

  @ViewBuilder private var dictation: some View {
    Section {
      shortcut(.dictate, label: "Shortcut").disabled(app.busy)
      if let error = keys.error, keys.recording == nil {
        Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
      }
      fnControls
    } footer: {
      Text("Hold Fn while speaking and release to finish. Or tap the shortcut to start and again to stop. Escape cancels.")
    }
    Section {
      LabeledContent("Transcribe with") {
        Menu(app.engineName(app.route, current: true)) {
          ForEach(Transcriber.Route.allCases, id: \.self) { route in
            if route != .connected || dashboard.remoteVisible {
              Button(app.engineName(route)) { app.selectEngine(route) }
            }
          }
        }.disabled(app.busy)
      }
      Text(engineDetail).foregroundStyle(.secondary)
      if app.route == .mac || app.route == .auto {
        DisclosureGroup {
          if !Transcriber.offlineReady {
            VStack(alignment: .leading, spacing: 7) {
              if Transcriber.whisper == nil {
                Text("Install whisper-cli with Homebrew in Terminal.").foregroundStyle(.secondary)
                Text("brew install whisper-cpp").font(.body.monospaced()).textSelection(.enabled)
              }
              if !FileManager.default.isReadableFile(atPath: Transcriber.model.path) {
                Link(
                  "Get ggml-small.bin (about 466 MB) ↗",
                  destination: URL(
                    string: "https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.bin")!
                )
                Text("Download a model, then choose the file below.")
              }
              Button("Check Again") { hub.objectWillChange.send() }
            }
          }
          HStack {
            Text(Transcriber.model.lastPathComponent).lineLimit(1).truncationMode(.middle)
              .help(Transcriber.model.path)
            Spacer()
            if prefs.url(forKey: "whisperModel") != nil {
              Button("Reset") {
                prefs.removeObject(forKey: "whisperModel")
                hub.objectWillChange.send()
              }
            }
            Button("Choose Model…") {
              let panel = NSOpenPanel()
              panel.allowedContentTypes = [UTType(filenameExtension: "bin") ?? .data]
              panel.prompt = "Choose Model"
              panel.message = "Select a trusted Whisper model in .bin format."
              if panel.runModal() == .OK, let url = panel.url, !app.busy {
                prefs.set(url, forKey: "whisperModel")
                hub.objectWillChange.send()
              }
            }
          }.disabled(app.busy)
        } label: {
          if Transcriber.offlineReady {
            Label("Local Whisper is installed", systemImage: "checkmark.circle")
          } else {
            Label(
              app.route == .mac ? "Set up local Whisper" : "Mac fallback is unavailable",
              systemImage: "exclamationmark.triangle"
            )
          }
        }
      }
      if app.route.usesPair {
        PairedSpeechStatus(fallback: app.route == .auto && Transcriber.offlineReady)
        Picker(
          "Server model",
          selection: binding(prefs.object(forKey: "accurate") as? Bool ?? true, "accurate")
        ) {
          Text("Cohere 2B").tag(true)
          Text("Nano").tag(false)
        }
      }
      if app.route == .dashboard {
        Text(
          "Recordings go to "
            + (prefs.string(forKey: "speechProvider") ?? "an unconfigured service")
            + ". Select this engine again to confirm a new address.")
      }
      if app.route == .connected {
        let target = prefs.string(forKey: "dictationHost") ?? ""
        if target != dashboard.stackName || dashboard.stackBoard == nil {
          Label("Reconnect to " + target + " to dictate.", systemImage: "exclamationmark.triangle")
          Button("Machines & Stats…") { hub.machines() }
        }
      }
      if app.route == .dashboard {
        Button("Configure on This Mac…") { dashboard.openLocal(.speech) }
      }
      let accurate = prefs.object(forKey: "accurate") as? Bool ?? true
      EngineSample(app: app, route: app.route, accurate: accurate)
        .id([
          app.route.rawValue, String(accurate), Transcriber.model.path,
          prefs.string(forKey: "dictationHost") ?? "", prefs.string(forKey: "speechProvider") ?? "",
        ])
    }
    SpeechStatus(dashboard: dashboard, hub: hub).id(dashboard.speechHost)
    Section("Recording") {
      Picker("Microphone", selection: binding(app.inputSelection, "microphone")) {
        Text("Automatic").tag("auto")
        Text("System Default").tag("system")
        ForEach(app.inputs, id: \.id) { mic in Text(mic.name).tag(mic.id) }
        if !["auto", "system"].contains(app.inputSelection)
          && !app.inputs.contains(where: { $0.id == app.inputSelection })
        {
          Text("Disconnected").tag(app.inputSelection)
        }
      }
      Picker("Language", selection: binding(app.language, "language")) {
        Text("Automatic").tag("")
        Text("English").tag("en")
        Text("Nederlands").tag("nl")
        Text("Ελληνικά").tag("el")
      }
      if AVCaptureDevice.authorizationStatus(for: .audio) != .authorized {
        LabeledContent("Microphone access needed") {
          Button("Permissions…") { hub.open(.permissions) }
        }
      }
    }
    Section {
      Picker("Text style", selection: binding(app.style.rawValue, "writingStyle")) {
        ForEach(WritingStyle.allCases, id: \.self) { style in
          Text(style.rawValue).tag(style.rawValue)
        }
      }
      Toggle("Paste automatically", isOn: binding(app.pasteEnabled, "copyOnly", inverted: true))
      if app.pasteEnabled && !app.canPaste {
        Button("Allow Accessibility for automatic paste…") { hub.open(.permissions) }
      }
      Button("Dictionary & Snippets…") { app.openLibrary() }
    } footer: {
      Text(
        "Without automatic paste, use ⌘V after dictating. Find per-app styles, English editing and test samples in the menu bar under Dictation Options."
      )
    }
  }

  @ViewBuilder private var writing: some View {
    Section("Writing model") {
      LabeledContent("Current model", value: hub.selected?.label ?? "Apple Intelligence")
      if let selected = hub.selected {
        Text("Selected text goes to " + selected.url + " until you quit Logios or switch back.")
        Button("Use Apple Intelligence") { hub.useApple() }
      } else {
        let status = ModelStatus.current(.default)
        Text(status.detail).foregroundStyle(.secondary)
        if let url = status.settingsURL { Link("Open System Settings", destination: url) }
      }
      HStack {
        Button(hub.loading ? "Looking for models…" : "Choose Logios Model…") { hub.choose() }
          .disabled(hub.loading)
        Button("AI Defaults…") { hub.dashboard.openLocal(.models) }
      }
    }
    Section("Selected text") {
      Text(
        "Select text in another app. Proofread fixes errors. Improve Sentences also adjusts phrasing. Review the changes before applying them."
      )
      Button("Edit Shortcuts…") { hub.open(.shortcuts) }
      if !AXIsProcessTrusted() { Button("Allow Accessibility…") { hub.open(.permissions) } }
    }
  }

  @ViewBuilder private var permissions: some View {
    Section {
      let mic = AVCaptureDevice.authorizationStatus(for: .audio)
      permission(
        "Microphone", "mic", "Records audio when you start dictation.", mic == .authorized,
        mic == .notDetermined ? "Allow…" : "Open Settings…"
      ) {
        if mic == .notDetermined {
          Task {
            _ = await AVCaptureDevice.requestAccess(for: .audio)
            hub.objectWillChange.send()
          }
        } else {
          app.micSettings()
        }
      }
      permission(
        "Accessibility", "accessibility",
        "macOS gives Logios control across apps. Logios uses it for automatic paste and proofreading. Hermes can’t use this permission. Leave it off to paste with ⌘V.",
        app.canPaste
      ) { app.showAccessibility() }
      LabeledContent("Fn works without Input Monitoring") {
        Button("Shortcuts…") { hub.open(.shortcuts) }
      }
    } footer: {
      Text(
        "After enabling Logios in Privacy & Security, quit and reopen it if asked. Check that you enabled the copy in Applications."
      )
    }
    Button("Check Again") {
      app.refreshShortcuts()
      hub.objectWillChange.send()
    }
  }

  private func permission(
    _ name: String, _ symbol: String, _ detail: String, _ allowed: Bool,
    _ title: String = "Open Settings…", action: @escaping () -> Void
  ) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Label(name, systemImage: symbol).fontWeight(.medium)
        Spacer()
        if allowed {
          Label("Allowed", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
        } else {
          Button(title, action: action)
        }
      }
      Text(detail).foregroundStyle(.secondary)
    }.padding(.vertical, 4)
  }

  @ViewBuilder private var general: some View {
    Section {
      LabeledContent(
        "Logios for Mac",
        value: "Beta " + (Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""))
      Button("Show in Finder") {
        NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
      }
      if !Bundle.main.bundlePath.hasPrefix("/Applications/")
        && !Bundle.main.bundlePath.hasPrefix(NSHomeDirectory() + "/Applications/")
      {
        Text(
          "To install, quit Logios and drag Logios.app into Applications. Eject the disk image, then open Logios from Applications."
        )
      }
    } footer: {
      Text(
        "Press ⌘W to close the dashboard and keep shortcuts running. Click Logios in the Dock or use Spotlight to bring it back. Press ⌘Q to quit."
      )
    }
    Section("Dashboard") {
      Button("Open Dashboard") { hub.show() }
      Button("Set Up Logios…") { hub.setup() }
      Button("Sign In to Dashboard") { hub.signIn() }
      Button("Logios Guide") { hub.guide() }
    }
  }
}

private struct FunctionCheck: View {
  @ObservedObject var monitor: FunctionMonitor
  let busy: Bool

  var body: some View {
    HStack {
      Group {
        switch monitor.test {
        case .idle: Text("Check Fn without recording.")
        case .waiting: Text("Hold Fn alone. The microphone stays off.")
        case .held: Text("Fn detected. Release it now.")
        case .passed:
          Label("Fn pressed and released.", systemImage: "checkmark.circle.fill")
            .foregroundStyle(.green)
        case .chord: Text("Release all keys and try Fn alone.")
        }
      }.foregroundStyle(.secondary)
      Spacer()
      if monitor.test == .idle {
        Button("Test Fn") { monitor.startTest() }.disabled(busy || !monitor.installed)
      } else {
        Button("End Test") { monitor.endTest() }
      }
    }
  }
}
