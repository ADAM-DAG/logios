import SwiftUI

@Observable @MainActor
final class SetupPlan {
  enum Stage { case welcome, tour, server, tools, review, stack, agent }
  var stage: Stage = .welcome
  var host = "" {
    didSet {
      if host != oldValue {
        result = .null
        inventory = .null
        auth = .null
      }
    }
  }
  var profiles = Set<String>() { didSet { result = .null } }
  var starter = false { didSet { result = .null } }
  var split = false { didSet { result = .null } }
  var goal = ""
  var note = ""
  var mailPreset = ""
  var model = ""
  var choices = [String: String]()
  var targets = [String: String]()
  var inventory: Payload = .null
  var result: Payload = .null
  var busy = false
  var message = ""
  var remember = true
  var startup = false
  var provider = "nous"
  var auth: Payload = .null
  var modelIndex = 0
  var review = [String: String]()
  var topic = ""
  var serverMethod = "SSH"
  var pairCode = ""
  var pairingKey = ""
  var targetLabel: String { host.or("Docker on this Mac") }
  var profileList: String { profiles.sorted().joined(separator: ",").or("core") }
  static let tools = [
    "models": "Chat", "mail": "Mail", "email": "Mail summaries and drafts", "speech": "Dictation",
    "writing": "Proofreading",
    "notifications": "Notifications", "hermes": "Hermes", "ollama": "Ollama",
    "compatible": "OpenAI-compatible",
    "enkrio": "Enkrio", "vikunja": "Vikunja", "github": "GitHub", "gitea": "Gitea", "n8n": "n8n",
    "custom": "Custom service", "homeassistant": "Home Assistant", "kuma": "Uptime Kuma",
    "restic": "Restic", "proxmox": "Proxmox",
  ]
  static let docker = [
    "speech": "voice", "hermes": "hermes", "ollama": "ai", "n8n": "automation", "gitea": "gitea",
    "kuma": "kuma", "vikunja": "vikunja", "homeassistant": "homeassistant", "restic": "restic",
  ]
  var keys: [String] { choices.keys.sorted() }
  func select(_ key: String, enabled: Bool, local: Bool) {
    if !enabled {
      choices[key] = nil
      targets[key] = nil
      if key == "mail" { choices["email"] = nil }
      return
    }
    if key == "email" { choices["mail"] = "connect" }
    choices[key] =
      ["models", "email"].contains(key)
      ? "model" : local && Self.docker[key] != nil ? "choose" : "connect"
  }
  func suggest(_ api: DashboardAPI, local: Bool) async throws {
    let answer = try await api.call(
      "models/setup", "POST", ["id": .string(model), "goal": .string(goal)])
    let mapping = [
      "chat": "models", "email-summaries-and-drafts": "email", "dictation": "speech",
      "proofreading": "writing", "inbox": "mail",
    ]
    let presets = [
      "gmail-inbox": "Google", "icloud-inbox": "iCloud", "fastmail-inbox": "Fastmail",
      "hostinger-inbox": "Hostinger",
    ]
    for feature in answer["features"].list.map(\.text) {
      let key = presets[feature] != nil ? "mail" : mapping[feature] ?? feature
      if let preset = presets[feature] { mailPreset = preset }
      if Self.tools[key] != nil { select(key, enabled: true, local: local) }
    }
  }
  func makeReview(_ api: DashboardAPI, ai: Bool) async throws {
    if ai {
      let response = try await api.call(
        "models/setup-plan", "POST",
        [
          "id": .string(model), "tasks": .object(choices.mapValues(Payload.string)),
          "note": .string(note),
        ])
      let values = response["actions"].fields.mapValues(\.text)
      guard Set(values.keys) == Set(choices.keys),
        choices.allSatisfy({ key, mode in
          mode == "choose"
            ? ["install", "connect"].contains(values[key] ?? "") : values[key] == mode
        })
      else { throw BoardError("The plan changed your selection. Review the tools manually.") }
      review = values
    } else {
      review = choices.mapValues { $0 == "choose" ? "connect" : $0 }
    }
    for key in keys where targets[key] == nil { targets[key] = host }
    stage = .review
  }
  var installations: [String: Set<String>] {
    var groups = [String: Set<String>]()
    for (key, mode) in review where mode == "install" {
      guard let profile = Self.docker[key] else { continue }
      let target = targets[key] ?? host
      groups[target, default: []].insert(profile)
      if groups[target]?.contains("ai") == true { groups[target]?.remove("hermes") }
    }
    return groups
  }
  func request(_ action: String) -> [String: String] {
    [
      "action": action, "value": host, "profiles": profileList,
      "target": host.isEmpty ? "mac" : "ssh",
      "starter": starter && profiles.contains("ai") ? "yes" : "no",
      "split": split && !host.isEmpty ? "yes" : "no",
      "remember": remember ? "yes" : "no", "startup": startup ? "yes" : "no", "provider": provider,
      "session": auth["session"].text, "choice": String(modelIndex),
    ]
  }
}

struct SetupView: View {
  let board: NativeBoard
  @Bindable var plan: SetupPlan
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var local: Bool { board.host == nil }
  var models: [Payload] { board.catalog["ai"]["models"].list }
  var body: some View {
    VStack(spacing: 0) {
      HStack {
        if plan.stage != .welcome {
          Button("Back", systemImage: "chevron.left") {
            if plan.stage == .review || plan.stage == .agent {
              plan.stage = .tools
            } else if plan.stage == .stack && !plan.review.isEmpty {
              plan.stage = .review
            } else {
              plan.stage = .welcome
            }
          }
        } else {
          Button("Setup tour", systemImage: "book") { plan.stage = .tour }
        }
        Spacer()
        if plan.busy { ProgressView().controlSize(.small) }
        Button(
          board.catalog["ready"].flag ? "Close setup" : "Skip setup", systemImage: "arrow.right"
        ) { finish() }
      }.buttonStyle(.borderless).padding(18)
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          if !plan.message.isEmpty {
            Text(plan.message).foregroundStyle(.secondary).textSelection(.enabled)
          }
          switch plan.stage {
          case .welcome: welcome
          case .tour: tour
          case .server: server
          case .tools: tools
          case .review: review
          case .stack: stack
          case .agent: agent
          }
        }.frame(maxWidth: 660).padding(.horizontal, 22).padding(.bottom, 26).frame(
          maxWidth: .infinity)
      }.id(plan.stage)
    }.disabled(plan.busy)
      .animation(reduceMotion ? nil : .snappy(duration: 0.22), value: plan.stage)
      .onChange(of: plan.stage) { old, new in
        plan.message = ""
        if old == .stack && new != .stack {
          board.dashboard?.setup.stopLogin()
          plan.auth = .null
        }
      }
      .onDisappear { if local { board.dashboard?.setup.stopLogin() } }
  }
  func perform(_ job: @escaping @MainActor () async throws -> Void) {
    guard !plan.busy else { return }
    plan.busy = true
    plan.message = ""
    board.execute {
      defer { plan.busy = false }
      try await job()
    }
  }
  func finish() {
    perform {
      try await board.api.call("ready", "POST")
      board.catalog["ready"] = .bool(true)
      board.setupVisible = false
      board.go(.home)
      await board.refresh()
    }
  }
  private var welcome: some View {
    VStack(spacing: 16) {
      if let image = NSApp.applicationIconImage {
        Image(nsImage: image).resizable().frame(width: 92, height: 92).accessibilityLabel("Logios")
      }
      Text("Welcome to Logios").font(.system(size: 34, weight: .semibold))
      Text(local ? "Where do you want to run your services?" : "Set up services on \(board.name)")
        .font(.title3).foregroundStyle(.secondary).padding(.bottom, 12)
      if local {
        choice("Linux server", "Keep services running while your Mac sleeps.", "server.rack") {
          plan.stage = .server
        }
        choice("This Mac", "Run services here while this Mac is awake.", "laptopcomputer") {
          plan.host = ""
          plan.stage = .tools
        }
        ForEach(board.hosts, id: \.self) { host in
          choice(host, "Open saved dashboard", "network") { board.dashboard?.connect(host) }
        }
        HStack {
          Button("Open existing dashboard") { board.settings(.machines) }
          Button("Mac shortcuts") { board.settings(.shortcuts) }
        }
      } else {
        choice("Choose tools", "Connect services or plan with a model.", "slider.horizontal.3") {
          plan.stage = .tools
        }
      }
      if !plan.choices.isEmpty {
        Button("Resume setup") { plan.stage = .tools }
        Button("Restart planner") {
          plan.choices = [:]
          plan.targets = [:]
          plan.review = [:]
          plan.goal = ""
          plan.note = ""
          plan.model = ""
          plan.profiles = []
          plan.host = ""
          plan.mailPreset = ""
        }
      }
    }.padding(.top, 40)
  }
  func choice(_ name: String, _ detail: String, _ symbol: String, _ action: @escaping () -> Void)
    -> some View
  {
    Button(action: action) {
      HStack(spacing: 16) {
        Image(systemName: symbol).font(.title).frame(width: 34)
        VStack(alignment: .leading, spacing: 5) {
          Text(name).font(.title3.weight(.semibold))
          Text(detail).foregroundStyle(.secondary)
        }
        Spacer()
        Image(systemName: "chevron.right").foregroundStyle(.secondary)
      }.padding(20).frame(maxWidth: .infinity, alignment: .leading).background(
        .white.opacity(0.085), in: RoundedRectangle(cornerRadius: 18, style: .continuous)
      ).contentShape(Rectangle())
    }.buttonStyle(.plain)
  }
  private var tour: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Setup tour").font(.largeTitle.bold())
      choice("Make Home yours", "Pin a note, arrange widgets and hide cards with Edit Home.", "pin")
      { finish() }
      choice(
        "Ask", "Use ⌘J to ask a question. Choose your provider and which tasks can use it.",
        "bubble.left"
      ) { board.settings(.models) }
      choice(
        "Connect inboxes", "Add Gmail or IMAP accounts, then use groups to switch addresses.",
        "tray"
      ) { board.settings(.services, service: "mail") }
      choice(
        "Dictate and proofread", "Record a shortcut and check permissions on this Mac.", "keyboard"
      ) { board.settings(.shortcuts) }
      Button("Open the Logios guide") { board.dashboard?.hub?.guide() }
    }
  }
  private var tools: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Choose your tools").font(.largeTitle.bold())
      BoardCard("Set up with AI", "sparkles") {
        HStack {
          Button("ChatGPT") { board.settings(.models) }
          Menu("Other providers") {
            ForEach(["hermes", "ollama", "compatible"], id: \.self) { id in
              Button(board.services.first(where: { $0.id == id })?.title ?? id) {
                board.settings(.services, service: id)
              }
            }
          }.fixedSize()
          if local {
            Menu("Install") {
              Button("ChatGPT on Linux") {
                plan.profiles = []
                plan.stage = .stack
              }
              Button("Hermes with a provider") {
                plan.profiles = ["hermes"]
                plan.stage = .stack
              }
              Button("Ollama and Hermes") {
                plan.profiles = ["ai"]
                plan.stage = .stack
              }
            }.fixedSize()
          }
        }
        if !models.isEmpty {
          Picker("Setup model", selection: $plan.model) {
            Text("Choose model").tag("")
            ForEach(models, id: \.id) { Text($0["label"].text).tag($0.id) }
          }
          TextField("What do you want to set up?", text: $plan.goal, axis: .vertical).lineLimit(
            2...5)
          Text(
            "Only the goal and feature list go to this model. Leave out secrets. Provider fees may apply."
          ).foregroundStyle(.secondary)
          Button("Suggest tools") {
            perform {
              try await plan.suggest(board.api, local: local)
              plan.message = "Suggestions selected. Review each choice below."
            }
          }
          .disabled(plan.goal.boardTrim.isEmpty || plan.model.isEmpty || plan.goal.count > 600)
        }
        Button("Ask my own AI agent") {
          plan.topic = ""
          plan.stage = .agent
        }
      }
      BoardCard("Manual setup", "checklist") {
        let ids = [
          "models", "mail", "email", "speech", "writing", "notifications", "hermes", "ollama",
          "compatible", "enkrio", "vikunja", "github", "gitea", "n8n", "custom", "homeassistant",
          "kuma", "restic", "proxmox",
        ]
        ForEach(ids, id: \.self) { key in tool(key) }
      }
      if local {
        Button("Review Docker installation…") { plan.stage = .stack }
        Button("Add Linux server…") { plan.stage = .server }
      }
      if !plan.keys.isEmpty {
        if local && !plan.model.isEmpty {
          TextField("Instructions without addresses or secrets", text: $plan.note, axis: .vertical)
          Text("Planning shares tool IDs, setup choices and instructions with your model.")
            .foregroundStyle(.secondary)
          Button("Ask model to review setup") {
            perform { try await plan.makeReview(board.api, ai: true) }
          }
        }
        Button("Review setup") { perform { try await plan.makeReview(board.api, ai: false) } }
          .buttonStyle(.borderedProminent)
      }
    }
  }
  @ViewBuilder func tool(_ key: String) -> some View {
    let selected = plan.choices[key] != nil
    HStack {
      Toggle(
        SetupPlan.tools[key] ?? key,
        isOn: Binding(get: { selected }, set: { plan.select(key, enabled: $0, local: local) }))
      Spacer()
      if selected && local && SetupPlan.docker[key] != nil {
        Picker(
          "Method",
          selection: Binding(
            get: { plan.choices[key] ?? "choose" }, set: { plan.choices[key] = $0 })
        ) {
          Text("Choose later").tag("choose")
          Text("Install").tag("install")
          Text("Connect").tag("connect")
        }.labelsHidden().frame(maxWidth: 145)
      }
      Button("Set up") { configure(key) }
    }
    if selected && local && SetupPlan.docker[key] != nil && plan.choices[key] != "connect" {
      Picker(
        "Install on",
        selection: Binding(get: { plan.targets[key] ?? plan.host }, set: { plan.targets[key] = $0 })
      ) {
        Text("This Mac").tag("")
        ForEach(Set(board.hosts + [plan.host]).filter { !$0.isEmpty }.sorted(), id: \.self) {
          Text($0)
        }
      }
    }
  }
  func configure(_ key: String) {
    switch key {
    case "models", "email": board.settings(.models)
    case "writing": board.settings(.writing)
    case "notifications": board.settings(.preferences)
    default: board.settings(.services, service: key)
    }
  }
  private var review: some View {
    VStack(alignment: .leading, spacing: 15) {
      Text("Review setup").font(.largeTitle.bold())
      ForEach(plan.keys, id: \.self) { key in
        BoardCard(SetupPlan.tools[key] ?? key, serviceIcon(key)) {
          if plan.review[key] == "install" {
            Text("Install on " + (plan.targets[key] ?? plan.host).or("This Mac"))
          } else {
            BoardRow(title: "Configure on " + board.name) { configure(key) }
          }
        }
      }
      if !plan.model.isEmpty
        && (plan.review["models"] == "model" || plan.review["email"] == "model")
      {
        Text(
          "Model · " + (models.first(where: { $0.id == plan.model })?["label"].text ?? plan.model))
        Button("Fill empty AI defaults…") {
          let routes = board.catalog["ai"]["routes"]
          let mail = plan.review["email"] == "model" && routes["mail"] == "off"
          let chat = plan.review["models"] == "model" && routes["chat"] == "off"
          guard mail || chat else {
            board.feedback = "Defaults are already set."
            return
          }
          guard
            confirmAction(
              "Use \(plan.model) on \(board.name)?",
              (chat ? "Enable chat. " : "")
                + (mail
                  ? "Share mail excerpts for summaries and drafts. Use only a trusted provider with tools disabled."
                  : ""),
              "Save defaults")
          else { return }
          perform {
            try await board.api.call(
              "models/setup", "PUT",
              ["id": .string(plan.model), "mail": .bool(mail), "chat": .bool(chat)])
            try await board.loadCatalog()
            plan.message = "Defaults saved."
          }
        }
      }
      ForEach(plan.installations.keys.sorted(), id: \.self) { host in
        Button("Review install on " + host.or("This Mac")) {
          let group = plan.installations[host] ?? []
          plan.host = host
          plan.profiles = group
          plan.result = .null
          plan.stage = .stack
        }
      }
      Button("Get help from my AI agent") {
        plan.topic = ""
        plan.stage = .agent
      }
      Button("Finish setup") { finish() }.buttonStyle(.borderedProminent)
    }
  }
  private var agent: some View {
    let tasks = plan.keys.map { key in
      (SetupPlan.tools[key] ?? key) + " · " + (plan.review[key] ?? plan.choices[key] ?? "connect")
        + " · " + (plan.targets[key] ?? plan.host).or("This Mac")
    }.joined(separator: "\n")
    let intro =
      local
      ? "Extract Logios.app/Contents/Resources/Logios-Setup.zip into a new private folder and follow AGENTS.md. Local dashboard port \(board.api.port ?? 0) is temporary."
      : "Use the existing dashboard on \(board.name)."
    let guidance =
      plan.topic.isEmpty
      ? tasks.or("Help me choose services.")
      : "Walk me through " + (SetupPlan.tools[plan.topic] ?? plan.topic) + " on "
        + (local ? plan.targetLabel : board.name)
        + ". Check available tools first and stop for private sign-ins."
    let brief =
      "Help me set up Logios. \(intro) Check the target, costs, downloads and services with me before applying any changes. Leave private sign-in and keys to me. Keep public access off.\n"
      + guidance
    return BoardCard("Review the handoff", "doc.on.doc") {
      Picker("Help with", selection: $plan.topic) {
        Text("My setup plan").tag("")
        ForEach(SetupPlan.tools.keys.sorted(), id: \.self) { key in
          Text(SetupPlan.tools[key] ?? key).tag(key)
        }
      }
      Text(brief).textSelection(.enabled)
      Text("This includes your chosen machine names. Review them before sharing.").foregroundStyle(
        .secondary)
      Button("Copy setup plan") {
        copyText(brief)
        plan.message = "Copied"
      }
      if local { Button("Extract setup files…") { request("installer") } }
    }
  }
}
