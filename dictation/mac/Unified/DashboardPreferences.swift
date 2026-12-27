import SwiftUI

struct ModelSettings: View {
  let board: NativeBoard
  @State private var choices: Payload = [:]
  @State private var busy = false
  @State private var download = ""
  @State private var search = ""
  var ai: Payload { board.catalog["ai"] }
  var plan: Payload { ai["plan"] }
  var tasks: [String] {
    ["chat", "vision", "mail"] + (ai["separateWidgets"].flag ? ["widgets"] : [])
  }
  var body: some View {
    Form {
      Section("Models on " + board.name) {
        if ai["models"].list.isEmpty {
          Text("Connect a provider to choose a model.")
        } else {
          if ai["models"].list.count > 10 { TextField("Filter models", text: $search) }
          ForEach(tasks, id: \.self) { key in route(key) }
          Text(
            "Chosen providers receive data for these tasks. Changing mail models stops existing inbox automation."
          ).foregroundStyle(.secondary)
          HStack {
            Button("Save defaults") { save() }.buttonStyle(.borderedProminent)
            Button("Test chat…") {
              guard
                confirmAction(
                  "Test the saved chat model?",
                  "Send a short test prompt. Your provider may charge for a reply.", "Test chat")
              else { return }
              perform("Chat test passed") {
                try await board.api.call("models/test", "POST", ["id": choices["chat"]])
              }
            }.disabled(choices["chat"] != ai["routes"]["chat"] || choices["chat"] == "off")
            Spacer()
            Text(ai["chatStatus"].text.capitalized + " " + ai["testedAt"].when).foregroundStyle(
              .secondary)
          }
        }
        if busy { ProgressView() }
      }
      if plan != .null {
        Section("ChatGPT plan") {
          if plan["sessionOnly"].flag {
            Text("Use only a private server you control. Sign in again after a restart.")
          }
          if plan["connected"].flag {
            Text(plan["email"].text.or("Connected"))
            Button("Disconnect…", role: .destructive) {
              guard
                confirmAction(
                  "Disconnect ChatGPT?", "Tasks using ChatGPT on this dashboard will turn off.",
                  "Disconnect")
              else { return }
              perform("") {
                let response = try await board.api.call("chatgpt/disconnect", "POST")
                board.feedback =
                  response["revoked"].flag
                  ? "Disconnected" : "Signed out here. Revoke Logios in ChatGPT settings too."
              }
            }
          } else {
            Text("Tasks using this plan count toward your OpenAI usage.")
            ProviderLogin(board: board, google: false, bodyData: [:])
          }
        }
      }
      Section("Providers") {
        ForEach(
          board.services.filter { ["hermes", "ollama", "compatible"].contains($0.id) }, id: \.id
        ) { service in
          BoardRow(title: service.title, detail: service["detail"].text) {
            board.settings(.services, service: service.id)
          }
        }
        if board.host?.isEmpty == false {
          Button("Change Hermes gateway model…") { board.settings(.hermes) }
        }
        if ai["download"].flag {
          TextField("Ollama model", text: $download)
          Button("Download…") {
            if confirmAction(
              "Download \(download) on \(board.name)?", "This can use several GB of disk space.",
              "Download")
            {
              perform("Model downloaded") {
                try await board.api.call("models/download", "POST", ["name": .string(download)])
              }
            }
          }.disabled(download.boardTrim.isEmpty)
        }
      }
    }.formStyle(.grouped).scrollContentBackground(.hidden).disabled(busy)
      .onChange(of: ai["routes"], initial: true) {
        choices = ai["routes"]
        if choices["widgets"] == .null && tasks.contains("widgets") {
          choices["widgets"] = choices["chat"]
        }
        download = ai["starterTag"].text
      }
  }
  func route(_ key: String) -> some View {
    let labels = [
      "chat": "Chat", "vision": "Photos", "mail": "Mail summaries and drafts", "widgets": "Widgets",
    ]
    let ids = ai["models"].list
    let selected = choices[key].text.or("off")
    return Picker(
      labels[key] ?? key, selection: Binding(get: { selected }, set: { choices[key] = .string($0) })
    ) {
      Text("Off").tag("off")
      if !ids.contains(where: { $0.id == selected }) && selected != "off" {
        Text("Unavailable · " + selected).tag(selected)
      }
      ForEach(
        ids.filter {
          $0.id == selected || search.isEmpty
            || $0["label"].text.localizedCaseInsensitiveContains(search)
        }, id: \.id
      ) {
        Text($0["label"].text).tag($0.id)
      }
    }
  }
  func save() {
    if choices["mail"] != "off" && choices["mail"] != ai["routes"]["mail"] {
      guard
        confirmAction(
          "Share email with this model?",
          "Only use a trusted provider with tools disabled. Email can contain malicious instructions.",
          "Save")
      else { return }
    }
    perform("Defaults saved") { try await board.api.call("models", "PUT", choices.picking(tasks)) }
  }
  func perform(_ message: String, _ action: @escaping @MainActor () async throws -> Void) {
    busy = true
    board.execute(message) {
      defer { busy = false }
      try await action()
      try await board.loadCatalog()
      await board.chat.load()
      await board.refresh()
    }
  }
}

struct ChatAccess: View {
  let board: NativeBoard
  @State private var access: Payload = .null
  @State private var busy = false
  var body: some View {
    Form {
      Section {
        Text(
          "Ask first covers one request. Restricting mail access stops affected inbox rules. Gmail also requires account consent."
        )
        ForEach(access["entries"].list.indices, id: \.self) { i in
          let entry = access["entries"].list[i]
          Picker(
            entry["label"].text,
            selection: Binding(get: { entry["mode"].text }, set: { save(entry, $0) })
          ) {
            Text("Allow").tag("allow")
            Text("Ask first").tag("ask")
            Text("Block").tag("block")
          }.disabled(entry["locked"].flag)
        }
      }
      Button("Mail accounts") { board.settings(.services, service: "mail") }
    }.formStyle(.grouped).scrollContentBackground(.hidden).disabled(busy)
      .task {
        do { access = try await board.api.call("chat/access") } catch { board.report(error) }
      }
  }
  func save(_ entry: Payload, _ mode: String) {
    busy = true
    board.execute {
      defer { busy = false }
      access = try await board.api.call(
        "chat/access", "PUT",
        ["key": entry["key"], "mode": .string(mode), "revision": access["revision"]])
    }
  }
}

struct DashboardPreferences: View {
  let board: NativeBoard
  @State private var times = ""
  @State private var zone = ""
  @State private var container = ""
  var prefs: Payload { board.catalog["preferences"] }
  var body: some View {
    Form {
      Section("Daily briefings") {
        TextField("Times", text: $times, prompt: Text("08:00, 13:30"))
        Picker("Time zone", selection: $zone) {
          ForEach(Set(TimeZone.knownTimeZoneIdentifiers + [zone, "UTC"]).sorted(), id: \.self) {
            Text($0)
          }
        }
        Button("Save schedule") {
          let hours = times.split(separator: ",").map { String($0).boardTrim }
          board.execute("Schedule saved") {
            try await board.api.call(
              "schedule", "PUT", ["times": .strings(hours), "zone": .string(zone)])
            try await board.loadCatalog()
          }
        }
        Text("Use up to eight 24-hour times. Clear the times to stop scheduled briefings.")
          .foregroundStyle(.secondary)
      }
      Section("Notifications") {
        Toggle(
          "Notify on this Mac while Logios is running",
          isOn: Binding(
            get: { board.notifications },
            set: { enabled in board.execute { try await board.enableNotifications(enabled) } }))
        if board.notifications {
          Button("Send Mac test") { board.notify("Notifications are connected.") }
        }
        Toggle(
          "Service alerts",
          isOn: Binding(
            get: { prefs["serviceAlerts"].flag },
            set: { enabled in
              board.execute {
                try await board.api.call("service-alerts", "PUT", ["enabled": .bool(enabled)])
                try await board.loadCatalog()
              }
            }))
        LabeledContent("iPhone devices", value: String(prefs["devices"].int))
        if prefs["push"].flag {
          Button("Test iPhone notifications…") {
            guard
              confirmAction(
                "Send a test notification?", "Notify devices registered on \(board.name).",
                "Send test")
            else { return }
            board.execute {
              let result = try await board.api.call("push/test", "POST")
              board.feedback =
                "Accepted by push service · \(result["sent"].int). Check delivery on your device."
            }
          }
        }
        Button("Machines & iPhone pairing") { board.settings(.machines) }
      }
      Section("Home") {
        Button("Edit widgets and shortcuts") {
          board.dashboard?.finishSettings()
          board.setupVisible = false
          board.go(.home)
          board.editHome = true
        }
        ForEach(prefs["cards"].list, id: \.id) { card in
          Toggle(
            card.title,
            isOn: Binding(
              get: { card["visible"].flag },
              set: { visible in
                board.execute {
                  try await board.api.call(
                    "home/connections/" + card.id.segment, "PUT", ["visible": .bool(visible)])
                  try await board.loadCatalog()
                  await board.refresh()
                }
              }))
        }
      }
      Section("Usage & machines") {
        LabeledContent("Activity reports", value: prefs["reports"].flag ? "Enabled" : "Off")
        Button("Plans & limits") {
          board.dashboard?.finishSettings()
          board.plans = true
        }
        DisclosureGroup("Import from FreeScout") {
          if prefs["history"] != .null {
            Text(
              "\(prefs["history"]["total"].int) conversations · \(prefs["history"]["missing"].int) missing attachments"
            )
          }
          Text(
            "Run on the source Docker host in the Logios folder. Check the source and preview the copy before applying. Keep a backup."
          )
          TextField("Container name", text: $container)
          let valid = container.wholeMatch(of: #/[a-zA-Z0-9][a-zA-Z0-9_.-]*/#) != nil
          let command =
            "python3 logios.py freescout --container " + (valid ? container : "CONTAINER")
            + (prefs["dashboardOnly"].flag ? " --dashboard-only" : "")
          ForEach([" --check-source", "", " --apply"], id: \.self) { suffix in
            HStack {
              Text(command + suffix).font(.body.monospaced()).textSelection(.enabled)
              Button("Copy") { copyText(command + suffix) }.disabled(!valid)
            }
          }
        }
      }
      Section("Logios · " + board.name) {
        Button("Resume setup") { board.showSetup() }
        Button("Open guide") { board.dashboard?.hub?.guide() }
        Button("Sign out…", role: .destructive) {
          if confirmAction(
            "Sign out of \(board.name)?",
            "Your saved connections and settings stay on this dashboard.", "Sign out")
          {
            board.signOut()
          }
        }
      }
    }.formStyle(.grouped).scrollContentBackground(.hidden)
      .onChange(of: prefs["schedule"], initial: true) {
        times = prefs["schedule"]["times"].list.map(\.text).joined(separator: ", ")
        zone = prefs["schedule"]["zone"].text.or(TimeZone.current.identifier)
      }
  }
}
