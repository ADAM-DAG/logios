import SwiftUI
import UniformTypeIdentifiers

struct ProviderLogin: View {
  let board: NativeBoard
  let google: Bool
  let bodyData: Payload
  var done: () -> Void = {}
  @State private var waiting = false
  @State private var state = ""
  @State private var running = false
  @State private var polling: Task<Void, Never>?
  var path: String { google ? "mail/google/" : "chatgpt/" }
  var body: some View {
    HStack {
      if waiting {
        ProgressView().controlSize(.small)
        Text("Finish in your browser")
        Button("Cancel") { cancel() }
      } else {
        Button(google ? "Continue with Google" : "Continue with ChatGPT") { start(false) }
        if !google && board.catalog["ai"]["plan"]["returning"].flag {
          Button("Use a different account") { start(true) }
        }
      }
    }.disabled(running).onDisappear { cancel() }
  }
  static func destination(_ raw: String, google: Bool) throws -> URL {
    guard let url = URL(string: raw), url.scheme == "https", url.port == nil, url.user == nil,
      url.password == nil,
      url.host == (google ? "accounts.google.com" : "auth.openai.com"),
      url.path == (google ? "/o/oauth2/v2/auth" : "/api/accounts/authorize")
    else { throw BoardError("Unexpected sign-in address. Reconnect and try again.") }
    return url
  }
  func start(_ new: Bool) {
    running = true
    polling = Task {
      defer {
        running = false
        waiting = false
      }
      do {
        let reply = try await board.api.call(
          path + "start", "POST", google ? bodyData : ["new": .bool(new)])
        let url = try Self.destination(reply["url"].text, google: google)
        try Task.checkCancellation()
        guard board.dashboard?.canInteract(board) == true else { return }
        state =
          URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: {
            $0.name == "state"
          })?.value ?? ""
        guard NSWorkspace.shared.open(url) else { throw BoardError("Couldn’t open your browser.") }
        waiting = true
        running = false
        for _ in 0..<500 {
          try await Task.sleep(for: .milliseconds(1200))
          let result = try await board.api.call(path + "status")
          if result["status"] == "waiting" { continue }
          waiting = false
          guard result["status"] == "connected" else {
            throw BoardError(result["error"].text.or("Sign-in ended. Try again."))
          }
          try await board.loadCatalog()
          await board.refresh()
          done()
          return
        }
        throw BoardError("Sign-in expired. Try again.")
      } catch { board.report(error) }
    }
  }
  func cancel() {
    polling?.cancel()
    if waiting {
      let token = state
      waiting = false
      Task { _ = try? await board.api.call(path + "cancel", "POST", ["state": .string(token)]) }
    }
  }
}

struct MailAccounts: View {
  let board: NativeBoard, service: Payload
  @State private var editing: Payload?
  @State private var bulk = false
  var body: some View {
    Form {
      if bulk {
        BulkInboxes(board: board) { bulk = false }
      } else if let editing {
        MailAccountForm(board: board, item: editing) { self.editing = nil }
      } else {
        Section("Inboxes on " + board.name) {
          ForEach(service["mailboxes"].list, id: \.id) { box in
            HStack {
              HealthDot(up: box["online"].flag)
              VStack(alignment: .leading) {
                Text(box["label"].text)
                Text(box["user"].text + (box["sending"].flag ? " · Can send" : " · Read only"))
                  .foregroundStyle(.secondary)
              }
              Spacer()
              Button("Edit") { editing = box }
              Button("Disconnect…", role: .destructive) {
                if confirmAction(
                  "Disconnect \(box["user"].text)?",
                  "Remove this account and stop automation on \(board.name). Saved drafts remain.",
                  "Disconnect")
                {
                  board.execute {
                    let result = try await board.api.call("mailboxes/" + box.id.segment, "DELETE")
                    board.feedback =
                      result["revoked"] == .bool(false)
                      ? "Disconnected. Revoke access in Google too." : "Disconnected"
                    try await board.loadCatalog()
                    await board.inbox.load(fresh: true)
                    await board.refresh()
                  }
                }
              }
            }
          }
          Button("Add inbox", systemImage: "plus") { editing = [:] }
          Button("Add multiple Hostinger inboxes") { bulk = true }
        }
      }
    }.formStyle(.grouped).scrollContentBackground(.hidden).onAppear {
      if service["mailboxes"].list.isEmpty || !board.planner.mailPreset.isEmpty {
        editing = ["preset": .string(board.planner.mailPreset)]
        board.planner.mailPreset = ""
      }
    }
  }
}

private struct MailAccountForm: View {
  let board: NativeBoard, item: Payload
  let close: () -> Void
  @State private var provider = "Google"
  @State private var user = ""
  @State private var label = ""
  @State private var host = ""
  @State private var password = ""
  @State private var smtp = ""
  @State private var smtpSecret = ""
  @State private var send = false
  @State private var ai = false
  @State private var busy = false
  @State private var client: Payload = .null
  @State private var configured = false
  let presets = [
    "Hostinger": ("imap.hostinger.com", "smtp.hostinger.com"),
    "Fastmail": ("imap.fastmail.com", "smtp.fastmail.com"),
    "Gmail app password": ("imap.gmail.com", "smtp.gmail.com"), "iCloud": ("imap.mail.me.com", ""),
    "Manual IMAP": ("", ""),
  ]
  var input: Payload {
    var values: Payload = ["user": .string(user.boardTrim), "label": .string(label.boardTrim)]
    if item.id.isEmpty {
      values["createOnly"] = .bool(true)
    } else {
      values["updateId"] = .string(item.id)
    }
    if provider == "Google" {
      values["ai"] = .bool(ai)
      values["write"] = .bool(send)
      if client != .null { values["installed"] = client }
    } else {
      values["host"] = .string(host.boardTrim)
      values["secret"] = .string(password)
      if send {
        values["smtpHost"] = .string(smtp.boardTrim)
        values["smtpSecret"] = .string(smtpSecret)
      }
    }
    return values
  }
  var body: some View {
    Section("Inbox on " + board.name) {
      Picker("Provider", selection: $provider) {
        Text("Gmail with Google").tag("Google")
        ForEach(presets.keys.sorted(), id: \.self) { Text($0) }
      }.disabled(!item.id.isEmpty)
      TextField("Email or username", text: $user).disabled(!item.id.isEmpty)
      TextField("Label", text: $label)
      if provider == "Google" {
        Link(
          "Enable Gmail API",
          destination: URL(
            string: "https://console.cloud.google.com/apis/library/gmail.googleapis.com")!)
        Link(
          "Create a Desktop OAuth client",
          destination: URL(string: "https://console.cloud.google.com/apis/credentials")!)
        Text(
          "Use the desktop app JSON from your own Google project. Continue only on a trusted dashboard."
        )
        Button(
          client != .null
            ? "Client selected · Replace…" : configured ? "Use a different client…" : "Choose JSON…"
        ) { choose() }
        Toggle("Allow sending and moving mail to Trash", isOn: $send)
        Toggle("Allow mail excerpts in chat and drafts", isOn: $ai)
        ProviderLogin(board: board, google: true, bodyData: input) {
          close()
          Task { await board.inbox.load(fresh: true) }
        }
        .disabled(!configured && client == .null)
      } else {
        TextField("IMAP host · TLS 993", text: $host).disabled(!item.id.isEmpty)
        SecureField("App password", text: $password)
        if provider != "iCloud" {
          Toggle(item["sending"].flag ? "Update outgoing settings" : "Enable sending", isOn: $send)
          if send {
            TextField("SMTP host · TLS 465", text: $smtp)
            SecureField("SMTP password if different", text: $smtpSecret)
          }
        }
        Button("Test and save") {
          busy = true
          board.execute {
            defer { busy = false }
            try await board.api.call("services/mail", "PUT", input)
            password = ""
            smtpSecret = ""
            try await board.loadCatalog()
            close()
            await board.inbox.load(fresh: true)
            await board.refresh()
          }
        }.disabled(
          password.isEmpty || user.boardTrim.isEmpty || host.boardTrim.isEmpty
            || (send && smtp.boardTrim.isEmpty))
      }
      if busy { ProgressView() }
      Button("Back to inboxes") { close() }
    }.disabled(busy)
      .onChange(of: provider) {
        password = ""
        smtpSecret = ""
        client = .null
        if item.id.isEmpty {
          host = presets[provider]?.0 ?? ""
          smtp = presets[provider]?.1 ?? ""
          send = false
          ai = false
        }
      }
      .onAppear {
        user = item["user"].text
        label = item["label"].text
        host = item["host"].text
        if !item.id.isEmpty {
          provider =
            item["gmail"].flag
            ? "Google" : presets.first(where: { $0.value.0 == host })?.key ?? "Manual IMAP"
          smtp = presets[provider]?.1 ?? ""
          ai = item["aiAllowed"].flag
          send = item["gmail"].flag && item["sending"].flag
        } else {
          provider = item["preset"].text.or("Google")
        }
      }
      .task {
        configured = (try? await board.api.call("mail/google/status")["configured"].flag) ?? false
      }
  }
  func choose() {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.json]
    guard panel.runModal() == .OK, let url = panel.url else { return }
    board.execute {
      client = try await Task.detached {
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        guard let data = try file.read(upToCount: 16385), data.count <= 16384,
          let config = try? JSONDecoder().decode(Payload.self, from: data)["installed"],
          config["client_id"].text.hasSuffix(".apps.googleusercontent.com"),
          !config["client_secret"].text.isEmpty
        else { throw BoardError("Select the JSON for a Google Desktop app client.") }
        return config.picking(["client_id", "client_secret"])
      }.value
    }
  }
}

private struct BulkInboxes: View {
  let board: NativeBoard
  let close: () -> Void
  @State private var text = ""
  @State private var addresses = [String]()
  @State private var passwords = [String: String]()
  @State private var completed = Set<String>()
  @State private var failed = [String: String]()
  @State private var send = false
  @State private var busy = false
  var body: some View {
    Section("Hostinger Mail on " + board.name) {
      if addresses.isEmpty {
        Text("Paste addresses only. Skip forwarding aliases.")
        TextField("Addresses", text: $text, axis: .vertical).lineLimit(4...8)
        Button("Review addresses") {
          let matches = text.matches(of: #/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/#)
          let list = Set(matches.map { String($0.output).lowercased() })
          guard !list.isEmpty, list.count <= 20 else {
            board.error = "Enter 1 to 20 inbox addresses."
            return
          }
          addresses = list.sorted()
          text = ""
        }
      } else {
        Toggle("Enable sending over SMTP", isOn: $send)
        ForEach(addresses, id: \.self) { address in
          if completed.contains(address) {
            Label(address, systemImage: "checkmark.circle")
          } else {
            SecureField(
              address,
              text: Binding(get: { passwords[address] ?? "" }, set: { passwords[address] = $0 }))
            if let error = failed[address] { Text(error).foregroundStyle(.orange) }
          }
        }
        if completed.count < addresses.count {
          Button(failed.isEmpty ? "Test and connect" : "Retry remaining") { submit() }
        }
      }
      if busy { ProgressView() }
      Button("Back to inboxes") { close() }
    }.disabled(busy)
  }
  func submit() {
    busy = true
    board.execute {
      defer { busy = false }
      for email in addresses where !completed.contains(email) {
        guard
          board.dashboard?.canInteract(board) == true && board.dashboard?.settingsVisible == true
        else { break }
        guard let password = passwords[email], !password.isEmpty else {
          failed[email] = "Enter the app password."
          continue
        }
        do {
          try await board.api.call(
            "services/mail", "PUT",
            [
              "createOnly": .bool(true), "user": .string(email), "host": "imap.hostinger.com",
              "secret": .string(password), "smtpHost": send ? "smtp.hostinger.com" : "",
            ])
          completed.insert(email)
          passwords[email] = nil
          failed[email] = nil
        } catch { failed[email] = error.localizedDescription }
      }
      try await board.loadCatalog()
      await board.inbox.load(fresh: true)
      await board.refresh()
    }
  }
}
