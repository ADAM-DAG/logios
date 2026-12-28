import SwiftUI

struct BoardSettings: View {
  let board: NativeBoard, pane: MacPane
  @State private var loading = false
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Text(pane.rawValue).font(.title2.bold())
        Spacer()
        if loading { ProgressView().controlSize(.small) }
        Button("Refresh", systemImage: "arrow.clockwise") { load(true) }.disabled(loading)
      }.padding(20)
      BoardFeedback(board: board)
      if board.signedOut {
        Button("Sign in again") { board.signInAgain() }.padding()
      } else if board.catalog != .null {
        switch pane {
        case .services: ServiceBrowser(board: board)
        case .models: ModelSettings(board: board)
        case .access: ChatAccess(board: board).id(board.catalogRevision)
        case .preferences: DashboardPreferences(board: board)
        default: EmptyView()
        }
      }
    }.onAppear { if !board.signedOut { load(false) } }
  }
  func load(_ fresh: Bool) {
    loading = true
    board.execute {
      defer { loading = false }
      try await board.loadCatalog(fresh: fresh)
    }
  }
}

struct ServiceBrowser: View {
  @Bindable var board: NativeBoard
  @State private var query = ""
  @State private var scope = "All services"
  var filtered: [Payload] {
    board.services.filter { s in
      (query.isEmpty || (s.title + " " + s["detail"].text).localizedCaseInsensitiveContains(query))
        && (scope == "All services"
          || (scope == "Connected" ? s["status"] != "unknown" : s["status"] == "unknown"))
    }.sorted { ($0.id == "enkrio" ? "" : $0.title) < ($1.id == "enkrio" ? "" : $1.title) }
  }
  var body: some View {
    if let id = board.serviceID, let service = board.services.first(where: { $0.id == id }) {
      VStack(alignment: .leading, spacing: 0) {
        HStack {
          Button("All services", systemImage: "chevron.left") { board.serviceID = nil }
          Text(service.title).font(.headline)
          Spacer()
          Text(board.name).foregroundStyle(.secondary)
        }.padding(.horizontal, 20)
        if id == "mail" {
          MailAccounts(board: board, service: service)
        } else {
          ServiceEditor(board: board, service: service).id(id)
        }
      }
    } else {
      VStack(spacing: 16) {
        HStack {
          BoardSearch("Search services", text: $query)
          Picker("Show", selection: $scope) {
            ForEach(["All services", "Connected", "Available"], id: \.self) { Text($0) }
          }.labelsHidden().fixedSize()
        }
        ScrollView {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 255), spacing: 12)], spacing: 12) {
            ForEach(filtered, id: \.id) { item in
              Button {
                board.serviceID = item.id
              } label: {
                HStack(spacing: 12) {
                  Image(systemName: serviceIcon(item.id)).font(.title3).foregroundStyle(.secondary)
                    .frame(width: 24)
                  VStack(alignment: .leading, spacing: 4) {
                    Text(item.title).font(.headline).lineLimit(1)
                    Text(item["detail"].text).font(.callout).lineLimit(2).foregroundStyle(
                      .secondary)
                  }
                  Spacer()
                  if item["status"] == "unknown" {
                    Image(systemName: "plus").foregroundStyle(.secondary)
                  } else {
                    HealthDot(up: item["status"] == "up")
                  }
                }.padding(14).frame(maxWidth: .infinity, minHeight: 84, alignment: .leading)
                  .background(
                    .white.opacity(0.075),
                    in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                  )
                  .contentShape(Rectangle())
              }.buttonStyle(.plain)
            }
          }
          if filtered.isEmpty { ContentUnavailableView.search(text: query) }
        }
        HStack {
          Button("Custom", systemImage: "plus") { board.serviceID = "custom" }
          Spacer()
          Button("Setup planner") { board.showSetup() }
        }
      }.padding(.horizontal, 20).padding(.bottom, 18)
    }
  }
}
func serviceIcon(_ id: String) -> String {
  [
    "mail": "envelope", "hermes": "bubble.left", "ollama": "cpu", "compatible": "server.rack",
    "n8n": "point.3.connected.trianglepath.dotted", "speech": "waveform",
    "github": "chevron.left.forwardslash.chevron.right",
    "gitea": "chevron.left.forwardslash.chevron.right", "enkrio": "checklist",
    "homeassistant": "house", "restic": "externaldrive", "proxmox": "desktopcomputer",
    "vikunja": "checkmark.square", "kuma": "heart.text.square",
  ][id] ?? "powerplug"
}

private struct ServiceEditor: View {
  let board: NativeBoard, service: Payload
  @State private var values: Payload = [:]
  @State private var paths = [String]()
  @State private var template = ""
  @State private var busy = false
  @State private var replace = ""
  @State private var overrideManaged = false
  var id: String { service.id }
  var form: Payload { service["form"] }
  var managed: Bool { service["managed"].flag }
  var fields: [Payload] {
    form["fields"].list.filter { field in
      (field["modes"].list.isEmpty || field["modes"].list.contains(values["mode"]))
        && (!field["whenAuth"].flag || values["auth"].text.or("none") != "none")
    }
  }
  var input: Payload {
    if form == .null {
      return values.picking(
        managed && id == "n8n" && !overrideManaged ? ["secret"] : ["url", "secret"])
    }
    return values.picking(fields.map { $0["key"].text })
  }
  func bind(_ key: String) -> Binding<String> {
    Binding(get: { values[key].text }, set: { values[key] = .string($0) })
  }
  var body: some View {
    Form {
      Section {
        Text(service["detail"].text).foregroundStyle(.secondary)
        if !form["guide"].text.isEmpty { Text(form["guide"].text) }
        if let url = serviceGuide { Link("Open provider guide", destination: url) }
        if id == "hermes" {
          Text(
            "Use the gateway API key and a trusted profile with tools disabled for setup and mail. Keep provider credentials in Hermes."
          )
        }
        if let address = URL(string: service["installed"]["url"].text), address.host != nil {
          Button("Use installed service") { values["url"] = .string(address.absoluteString) }
          Button("Open installed service") { board.open(address.absoluteString) }
        }
        if managed { Toggle("Use a different endpoint", isOn: $overrideManaged) }
        if id == "speech" {
          Button("Dictation settings") { board.settings(.dictation) }
          if board.host?.isEmpty == false {
            Button("Set up or start Whisper on \(board.name)…") {
              perform {
                guard let dashboard = board.dashboard else { return }
                board.feedback = try await dashboard.installDictation(on: board)
                try await board.loadCatalog(fresh: true)
              }
            }
          }
        }
        if board.host == nil && StackInstall.names[profile] != nil {
          Button("Plan a Docker install…") {
            board.planner.profiles = [profile]
            board.planner.stage = .stack
            board.showSetup()
          }
        }
      }
      if !managed || overrideManaged || id == "n8n" {
        Section("Connection") {
          if form == .null {
            if !managed || overrideManaged {
              TextField(
                "Service URL", text: bind("url"), prompt: Text("https://service.example.org"))
            }
            SecureField(id == "n8n" ? "API key" : "API key if required", text: bind("secret"))
          } else {
            ForEach(fields.indices, id: \.self) { i in field(fields[i]) }
            if values["mode"] == "json" {
              Button("Find fields") {
                perform {
                  paths = try await board.api.call("services/discover", "POST", input)["paths"].list
                    .map(\.text)
                }
              }
              ForEach(paths, id: \.self) { path in
                Button(path, systemImage: "plus.circle") {
                  let old = values["fields"].text
                  values["fields"] = .string(
                    old + (old.isEmpty ? "" : "\n")
                      + (path.components(separatedBy: ".").last ?? "Value") + " = " + path)
                }
              }
            }
            if service["status"] == "unknown" {
              Picker("Replace connection", selection: $replace) {
                Text("Keep all connections").tag("")
                ForEach(board.catalog["preferences"]["cards"].list, id: \.id) { card in
                  Text(card.title).tag(card.id)
                }
              }
            }
          }
          HStack {
            if busy { ProgressView().controlSize(.small) }
            Spacer()
            if form != .null { Button("Test") { submit(test: true) } }
            Button("Test and save") { submit(test: false) }.buttonStyle(.borderedProminent)
          }
        }
      }
      if id == "custom" || id.hasPrefix("custom-") {
        Section("Plugin template") {
          if id == "custom" {
            TextField("Paste template JSON", text: $template, axis: .vertical).lineLimit(2...5)
            Button("Load template") {
              do {
                values = try Self.parseTemplate(template)
                paths = []
              } catch { board.report(error) }
            }
          } else {
            let safe = service["target"].picking(["name", "mode", "auth", "fields"]).with([
              "format": "logios-plugin-v1"
            ])
            Text(safe.json).textSelection(.enabled)
            Button("Copy template") { copyText(safe.json) }
          }
        }
      }
      if !managed && service["status"] != "unknown" {
        Button("Disconnect…", role: .destructive) {
          if confirmAction(
            "Disconnect \(service.title)?",
            "Remove this connection and turn off tasks using it on \(board.name).", "Disconnect")
          {
            perform {
              try await board.api.call("services/" + id.segment, "DELETE")
              try await reload()
            }
          }
        }
      }
    }.formStyle(.grouped).scrollContentBackground(.hidden).disabled(busy)
      .onAppear {
        for field in form["fields"].list {
          let key = field["key"].text
          let value = service["target"][key]
          if value != .null {
            values[key] = .string(value.text.or(value.json))
          } else if field["default"] != .null {
            values[key] = field["default"]
          }
        }
      }
  }
  var profile: String { ["ollama": "ai", "n8n": "automation", "speech": "voice"][id] ?? id }
  var serviceGuide: URL? {
    [
      "ollama": "https://ollama.com/download/mac",
      "hermes": "https://hermesagent.com/docs/getting-started/installation",
      "compatible": "https://lmstudio.ai", "speech": "https://github.com/ggml-org/whisper.cpp",
      "n8n": "https://docs.n8n.io/api/authentication/",
    ][id].flatMap(URL.init(string:))
  }
  @ViewBuilder func field(_ field: Payload) -> some View {
    let key = field["key"].text
    let label = field["label"].text + (field["required"].flag ? "" : " (optional)")
    let hint = Text(field["placeholder"].text)
    switch field["type"].text {
    case "select":
      Picker(label, selection: bind(key)) {
        ForEach(field["options"].fields.keys.sorted(), id: \.self) {
          Text(field["options"][$0].text).tag($0)
        }
      }
    case "textarea":
      TextField(label, text: bind(key), prompt: hint, axis: .vertical).lineLimit(3...8)
    case "password": SecureField(label, text: bind(key))
    default: TextField(label, text: bind(key), prompt: hint)
    }
  }
  func submit(test: Bool) {
    if !test && !replace.isEmpty
      && !confirmAction(
        "Replace \(replace)?", "The old connection is removed after validation.", "Replace")
    {
      return
    }
    let params = (test ? ["test=1"] : []) + (replace.isEmpty ? [] : ["replace=" + replace.segment])
    let path =
      "services/" + id.segment + (params.isEmpty ? "" : "?" + params.joined(separator: "&"))
    perform {
      let result = try await board.api.call(path, "PUT", input)
      board.feedback =
        result["partial"].flag
        ? "Some data is unavailable." : test ? "Connection verified" : "Connection saved"
      if !test { try await reload() }
    }
  }
  func reload() async throws {
    values = [:]
    board.serviceID = nil
    try await board.loadCatalog()
    await board.refresh()
  }
  func perform(_ job: @escaping @MainActor () async throws -> Void) {
    busy = true
    board.execute {
      defer { busy = false }
      try await job()
    }
  }
  static func parseTemplate(_ text: String) throws -> Payload {
    let data = try JSONDecoder().decode(Payload.self, from: Data(text.utf8))
    let safe = data.picking(["format", "name", "mode", "auth", "fields"])
    guard data == safe, data["format"] == "logios-plugin-v1", !data["name"].text.boardTrim.isEmpty,
      data["name"].text.count <= 60, ["link", "health", "json"].contains(data["mode"].text),
      data["mode"] == "link" || ["none", "bearer", "api-key", "token"].contains(data["auth"].text),
      data["fields"].text.components(separatedBy: "\n").count <= 6
    else { throw BoardError("Use a Logios template without URLs or credentials.") }
    return safe.picking(["name", "mode", "auth", "fields"])
  }
}

@MainActor func copyText(_ value: String) {
  NSPasteboard.general.prepareForNewContents(with: .currentHostOnly)
  NSPasteboard.general.setString(value, forType: .string)
}
