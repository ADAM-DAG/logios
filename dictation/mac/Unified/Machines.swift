import AppKit
import SwiftUI

// Both the local setup wizard and the native UI use these two profile files.
// No ticket, password or server-supplied label becomes a launch destination.
struct MachineStore {
  let home: URL
  private var saved: URL { home.appendingPathComponent("dashboard-hosts.json") }
  private var startup: URL { home.appendingPathComponent("startup-host.json") }

  private var shared: URL { home.appendingPathComponent("mac-stat-sharing.json") }

  // This is a separate, explicit grant per SSH address or local Docker host.
  // Never infer consent from the startup host or a previously open session.
  var sharing: Set<String> {
    guard let data = try? Data(contentsOf: shared),
      let names = try? JSONDecoder().decode(Set<String>.self, from: data)
    else { return [] }
    return names
  }

  func setSharing(_ enabled: Bool, with name: String) throws {
    guard StackInstall.validHost(name) || name == "Docker on this Mac" else {
      throw AppFailure.generationFailed
    }
    var names = sharing
    if enabled { names.insert(name) } else { names.remove(name) }
    try JSONEncoder().encode(names.sorted()).write(to: shared, options: .atomic)
  }

  var hosts: [String] {
    guard let data = try? Data(contentsOf: saved), data.count <= 8192,
      let values = try? JSONDecoder().decode([String].self, from: data)
    else { return [] }
    return Array(values.filter(StackInstall.validHost).prefix(8))
  }
  var preferred: String {
    guard let data = try? Data(contentsOf: startup), data.count < 1024,
      let host = try? JSONDecoder().decode(String.self, from: data),
      StackInstall.validHost(host)
    else { return "" }
    return host
  }
  func saveHosts(_ values: [String]) throws {
    guard values.allSatisfy(StackInstall.validHost) else { throw AppFailure.generationFailed }
    try JSONEncoder().encode(Array(values.prefix(8))).write(to: saved, options: .atomic)
  }
  func setStartup(_ host: String) throws {
    guard host.isEmpty || StackInstall.validHost(host) else { throw AppFailure.generationFailed }
    try JSONEncoder().encode(host).write(to: startup, options: .atomic)
  }
}

struct MachineSettings: View {
  @ObservedObject var dashboard: Dashboard
  @State private var address = ""
  @State private var remember = true
  @State private var saveError = false
  @State private var forgetError = false

  var body: some View {
    let store = dashboard.machines
    let hosts = store.hosts
    let startup = store.preferred
    let value = address.trimmingCharacters(in: .whitespacesAndNewlines)
    Section {
      Picker(
        "Open at launch",
        selection: Binding(
          get: { startup },
          set: {
            do {
              try store.setStartup($0)
              dashboard.refreshMachines()
              saveError = false
            } catch { saveError = true }
          })
      ) {
        Text("This Mac").tag("")
        ForEach(hosts, id: \.self) { Text($0).tag($0) }
        if !startup.isEmpty && !hosts.contains(startup) { Text(startup).tag(startup) }
      }
      if saveError { Text("Couldn’t save your startup choice.").foregroundStyle(.orange) }
    } footer: {
      Text("A server opens through a private SSH tunnel. Your Mac settings stay here.")
    }
    if dashboard.remoteVisible, !dashboard.connectedHost.isEmpty {
      PhonePairing(host: dashboard.connectedHost, archive: dashboard.archive, home: dashboard.companion.home)
        .id(dashboard.connectedHost)
    }
    Section {
      let current = dashboard.stackName
      if current.isEmpty && store.sharing.isEmpty {
        Text("Connect a dashboard below to share Mac stats.").foregroundStyle(.secondary)
      }
      if !current.isEmpty {
        Toggle(
          isOn: Binding(
            get: { store.sharing.contains(current) },
            set: { dashboard.setSharing($0, with: current) }
          )
        ) {
          Text("Share Mac stats with " + current)
          if dashboard.sharing != .off {
            Label(
              dashboard.sharing.rawValue,
              systemImage: dashboard.sharing == .active
                ? "checkmark.circle.fill" : "arrow.triangle.2.circlepath"
            )
            .foregroundStyle(dashboard.sharing == .active ? Color.green : .secondary)
          }
        }.disabled(dashboard.sharing == .stopping)
      }
      ForEach(store.sharing.subtracting([current]).sorted(), id: \.self) { name in
        HStack {
          Text(name)
          Spacer()
          Text("Disconnected").foregroundStyle(.secondary)
          Button("Stop Sharing") { dashboard.setSharing(false, with: name) }
        }
      }
      if let error = dashboard.sharingError { Text(error).foregroundStyle(.orange) }
    } header: {
      Text("Mac stats")
    } footer: {
      Text(
        "Share CPU, memory, disk, load and uptime every 10 seconds while connected. Sharing resumes on reconnect. Chat access is separate."
      )
    }
    Section("Dashboards") {
      machine("This Mac", "laptopcomputer", !dashboard.remoteVisible) { dashboard.switchTo(false) }
      if dashboard.stackView != nil {
        machine(dashboard.stackName, "server.rack", dashboard.remoteVisible) {
          dashboard.switchTo(true)
        }
        Button("Disconnect \(dashboard.stackName)") { dashboard.disconnectStack() }
      }
      ForEach(hosts.filter { $0 != dashboard.connectedHost }, id: \.self) { host in
        HStack {
          machine(host, "server.rack", false) { dashboard.connect(host) }
          Button("Forget") {
            do {
              try dashboard.forgetMachine(host)
              forgetError = false
            } catch { forgetError = true }
          }.accessibilityLabel("Forget " + host)
            .disabled(dashboard.connecting != nil)
        }
      }
      if forgetError { Text("Couldn’t remove the saved address.").foregroundStyle(.orange) }
      if let connecting = dashboard.connecting {
        HStack {
          ProgressView().controlSize(.small)
          Text("Connecting to " + connecting + "…").lineLimit(1).truncationMode(.middle)
          Spacer()
          Button("Cancel") { dashboard.disconnectStack() }
        }
      }
      if let problem = dashboard.problem { Text(problem).foregroundStyle(.orange) }
    }
    Section("Connect an existing dashboard") {
      TextField("SSH address", text: $address, prompt: Text("alias or user@host"))
        .autocorrectionDisabled().textContentType(.none)
      Toggle("Remember this address", isOn: $remember)
      if !value.isEmpty && !StackInstall.validHost(value) {
        Text("Use an SSH host or alias without a URL, port or password.").foregroundStyle(.orange)
      }
      HStack {
        Button("Docker on This Mac…") { dashboard.connect("") }
        Spacer()
        Button("Connect…") { dashboard.connect(value, remember: remember) }
          .disabled(!StackInstall.validHost(value))
      }
    }.disabled(dashboard.connecting != nil || dashboard.web == nil)
    Section {
      Button("Set Up Logios…") { dashboard.showSetup() }
    } footer: {
      Text(
        "For a new server or service, start with the setup guide. Disconnecting leaves services running."
      )
    }
  }

  private func machine(
    _ name: String, _ symbol: String, _ current: Bool, open: @escaping () -> Void
  ) -> some View {
    HStack {
      Label(name, systemImage: symbol).lineLimit(1).truncationMode(.middle)
      Spacer()
      if current { Text("Viewing").foregroundStyle(.secondary) }
      Button(current ? "Show" : "Open", action: open).disabled(dashboard.connecting != nil)
    }
  }
}

extension Dashboard {
  var machines: MachineStore { MachineStore(home: companion.home) }
  var remoteVisible: Bool { stackView?.isHidden == false }

  func switchTo(_ remote: Bool) {
    selectStack(remote)
    show()
  }

  func forgetMachine(_ host: String) throws {
    guard StackInstall.validHost(host) else { throw AppFailure.generationFailed }
    let store = machines
    if store.sharing.contains(host) {
      setSharing(false, with: host)
      guard !store.sharing.contains(host) else { throw AppFailure.generationFailed }
    }
    if store.preferred == host { try store.setStartup("") }
    if let prefs = hub?.owner.prefs, prefs.string(forKey: "dictationHost") == host {
      prefs.removeObject(forKey: "dictationHost")
      if hub?.owner.route == .connected { prefs.removeObject(forKey: "route") }
    }
    try store.saveHosts(store.hosts.filter { $0 != host })
    refreshMachines()
  }

  func refreshMachines() {
    objectWillChange.send()
    updateBar()
    web?.evaluateJavaScript("window.dispatchEvent(new Event('logios:machines'))")
  }

  func connect(_ host: String, remember: Bool = false) {
    guard connecting == nil, web != nil,
      let stack = try? StackInstall(
        request: ["target": host.isEmpty ? "mac" : "ssh", "starter": "no"], value: host)
    else { return }
    #if !LOGIOS_TEST
      let alert = NSAlert()
      alert.messageText = "Open \(stack.label)?"
      alert.informativeText =
        (stack.local
          ? "Sign in to your local Docker dashboard."
          : "Send the bundled installer over SSH and sign in through a private tunnel.")
        + (stackView == nil ? "" : " This disconnects the other dashboard.")
        + (remember ? " Save this address on this Mac." : "")
      alert.addButton(withTitle: "Cancel")
      alert.addButton(withTitle: "Open")
      guard alert.runModal() == .alertSecondButtonReturn else { return }
    #endif
    Task {
      do {
        try await openStack(stack, archive: archive)
        if remember && !host.isEmpty {
          do { try machines.saveHosts([host] + machines.hosts.filter { $0 != host }) } catch {
            problem = "Connected, but couldn’t save this address."
          }
        }
        refreshMachines()
        show()
      } catch is CancellationError {
        return
      } catch {
        connectionFailed(stack)
      }
    }
  }
}
