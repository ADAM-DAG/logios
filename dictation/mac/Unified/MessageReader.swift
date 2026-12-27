import SwiftUI
@preconcurrency import libxml2

// No HTML importer, CSS, subresources or script runtime. Emit only inline
// presentation intents, whitespace and explicit HTTP(S) links.
enum MessageText {
  static func formatted(_ html: String) async -> AttributedString? {
    guard !html.isEmpty, html.utf8.count <= 1_048_576 else { return nil }
    let flags =
      HTML_PARSE_NONET.rawValue | HTML_PARSE_NOERROR.rawValue | HTML_PARSE_NOWARNING.rawValue
    guard let doc = htmlReadMemory(html, Int32(html.utf8.count), nil, "UTF-8", Int32(flags)) else {
      return nil
    }
    defer { xmlFreeDoc(doc) }
    var result = AttributedString()
    var nodes = 0
    func walk(_ first: xmlNodePtr?, depth: Int, style: InlinePresentationIntent, link: URL?) {
      guard depth < 60 else { return }
      var node = first
      while let current = node, nodes < 24000, !Task.isCancelled {
        nodes += 1
        let child = current.pointee
        node = child.next
        if child.type == XML_TEXT_NODE, let raw = child.content {
          var text = AttributedString(String(cString: raw))
          text.inlinePresentationIntent = style
          text.link = link
          result += text
          continue
        }
        guard child.type == XML_ELEMENT_NODE, let name = child.name else { continue }
        let tag = String(cString: name).lowercased()
        var format = style
        var target = link
        switch tag {
        case "head", "script", "style", "iframe", "svg", "object", "img", "video", "audio", "form",
          "template", "noscript":
          continue
        case "h1", "h2", "h3", "strong", "b", "th": format.insert(.stronglyEmphasized)
        case "i", "em", "blockquote": format.insert(.emphasized)
        case "s", "del": format.insert(.strikethrough)
        case "code", "pre": format.insert(.code)
        case "li": result += AttributedString("• ")
        case "a":
          if let href = xmlGetProp(current, "href") {
            defer { xmlFree(href) }
            if let url = URL(string: String(cString: href)),
              ["https", "http"].contains(url.scheme), url.host != nil, url.user == nil,
              url.password == nil
            {
              target = url
            }
          }
        default: break
        }
        walk(child.children, depth: depth + 1, style: format, link: target)
        if ["br", "p", "div", "tr", "li", "blockquote", "pre", "h1", "h2", "h3"].contains(tag) {
          result += AttributedString("\n")
        }
        if ["th", "td"].contains(tag) { result += AttributedString("  ") }
      }
    }
    walk(xmlDocGetRootElement(doc), depth: 0, style: [], link: nil)
    return result.characters.isEmpty || nodes >= 24000 ? nil : result
  }
}

// Keep controls and scroll view alive across selections. Asynchronous results
// belong to a single message even when another row has already been selected.
@MainActor @Observable
final class ReaderState {
  var complete: Payload?
  var formatted: AttributedString?
  var plain = false
  var busy = false
  var summary = ""
}

struct MessageReader: View {
  let row: MailEntry
  let store: MailStore
  let board: NativeBoard
  let compact: Bool
  let detail: ReaderState
  @State private var scroll = ScrollPosition(edge: .top)
  var item: Payload { detail.complete ?? row.item }
  var saved: Payload? { store.workspace["drafts"].list.first { $0.id == row.id } }
  var body: some View {
    VStack(spacing: 0) {
      HStack {
        if compact { Button("Back", systemImage: "chevron.left") { store.reading = false } }
        if let saved {
          Button("Edit draft") { store.compose(saved) }
        } else if !row.outgoing {
          Button("Reply", systemImage: "arrowshape.turn.up.left") {
            store.compose(row.reply(all: false))
          }.keyboardShortcut("r", modifiers: [.command, .shift])
          if !row.reply(all: true)["cc"].text.isEmpty {
            Button("Reply all") { store.compose(row.reply(all: true)) }
          }
        }
        Spacer()
        if detail.busy { ProgressView().controlSize(.small) }
        if !row.outgoing {
          let open = item["state"] == "open"
          Button(open ? "Done" : "Reopen", systemImage: open ? "checkmark" : "arrow.uturn.backward")
          {
            Task { await store.change([row], to: open ? "done" : "open") }
          }.disabled(store.saving)
          Menu {
            Button(item["bucket"] == "needs" ? "Move to FYI" : "Needs you") { store.label(row) }
            Button("Summarize") { generate(false) }
            Button("Draft a reply") { generate(true) }.disabled(saved != nil)
            Button("Ask about mail") { board.ask("Find mail about " + row.subject) }
            if item["folder"].text.uppercased().or("INBOX") == "INBOX" {
              Divider()
              Button("Move to Trash…", role: .destructive) {
                board.execute {
                  if try await board.dashboard?.approve("trash", item: item, board: board) == true {
                    store.clearPage()
                    await store.load(fresh: true)
                  }
                }
              }
            }
          } label: {
            Label("Message actions", systemImage: "ellipsis.circle")
          }.labelStyle(.iconOnly).fixedSize()
        }
      }.disabled(detail.busy).padding(.horizontal, 16).frame(height: 46)
      Divider()
      ScrollView {
        VStack(alignment: .leading, spacing: 15) {
          Text(row.subject).font(.title2.bold()).textSelection(.enabled)
          HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
              Text(row.sender).font(.headline)
              if !item["address"].text.isEmpty {
                Text(item["address"].text).foregroundStyle(.secondary)
              }
              if !item["mailbox"].text.isEmpty {
                Text(item["mailbox"].text).foregroundStyle(.secondary)
              }
            }
            Spacer()
            if row.date > 0 {
              Text(Date(timeIntervalSince1970: row.date / 1000).formatted()).font(.callout)
                .foregroundStyle(.secondary)
            }
          }
          ForEach(["to", "cc", "bcc"], id: \.self) { key in
            if !item[key].text.isEmpty {
              Text(key.capitalized + "  " + item[key].text).foregroundStyle(.secondary)
            }
          }
          if !detail.summary.isEmpty { BoardCard("Summary", "sparkles") { Text(detail.summary) } }
          if item["partial"].flag {
            if detail.complete == nil {
              Button("Load full message and attachments") {
                detail.busy = true
                board.execute {
                  defer { detail.busy = false }
                  let result = try await store.api.call(row.path)
                  detail.complete = row.item.with(result.fields)
                }
              }.disabled(detail.busy)
            } else {
              Text("Message truncated. Open the original in your provider.")
            }
          }
          ForEach(Array(item["files"].list.enumerated()), id: \.offset) { i, file in
            Button(file["name"].text + " · " + file["size"].bytes, systemImage: "arrow.down.circle")
            {
              board.download(row.attachment(file, at: i), name: file["name"].text)
            }
          }
          Divider()
          if let formatted = detail.formatted {
            Button(detail.plain ? "Show formatted message" : "Show plain text") {
              detail.plain.toggle()
            }
            .buttonStyle(.borderless)
            if !detail.plain { Text(formatted).lineSpacing(4) }
          }
          if detail.formatted == nil || detail.plain {
            Text(verbatim: item["body"].text.or(item["text"].text)).lineSpacing(4)
          }
        }.font(.system(size: 14)).textSelection(.enabled).padding(22).frame(
          maxWidth: .infinity, alignment: .leading)
      }.scrollPosition($scroll).onChange(of: row.id) { scroll.scrollTo(edge: .top) }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }.task(id: row.id + item["html"].text) {
      if !item["html"].text.isEmpty {
        detail.formatted = await MessageText.formatted(item["html"].text)
      }
    }
  }
  func generate(_ draft: Bool) {
    detail.busy = true
    board.execute {
      defer { detail.busy = false }
      let reply = try await store.api.call(
        "mail/" + row.id.segment + (draft ? "/write" : "/brief"), "POST", [:])
      guard store.chosen == row.id else { return }
      if draft {
        store.compose(row.reply(all: false).with(["text": reply["draft"]]))
      } else {
        detail.summary = reply["summary"].text
      }
    }
  }
}

struct FocusMail: View {
  let board: NativeBoard, store: MailStore
  @State private var bucket = "needs"
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        Picker("Focus", selection: $bucket) {
          Text("Needs you").tag("needs")
          Text("FYI").tag("fyi")
          Text("Handled").tag("handled")
        }.pickerStyle(.segmented)
        if bucket == "handled" {
          ForEach(board.snapshot["handled"].list, id: \.id) { group in
            BoardCard(group.title, "checkmark.circle") {
              Text(group["detail"].text)
              ForEach(group["entries"].list, id: \.id) { row in
                BoardRow(title: row["subject"].text, detail: row["from"].text) {
                  store.open(row.id)
                }
              }
            }
          }
        } else {
          let messages = board.snapshot["mails"].list.filter { $0["bucket"].text == bucket }
          if messages.isEmpty { ContentUnavailableView("No open mail", systemImage: "tray") }
          ForEach(messages, id: \.id) { row in
            BoardCard(row["subject"].text, "envelope") {
              BoardRow(
                title: row["from"].text, detail: row["summary"].text, value: row["receivedAt"].when
              ) { store.open(row.id) }
              HStack {
                Button("Done") { Task { await store.change([MailEntry(row)], to: "done") } }
                Button("Waiting") { Task { await store.change([MailEntry(row)], to: "waiting") } }
              }
            }
          }
        }
      }.padding(18).frame(maxWidth: 780)
    }
  }
}

struct InboxGroups: View {
  let store: MailStore
  @Environment(\.dismiss) var dismiss
  @State private var group: Payload = [:]
  @State private var error = ""
  @State private var busy = false
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("Inbox groups").font(.title2.bold())
      Picker(
        "Edit",
        selection: Binding(
          get: { group.id }, set: { id in group = store.groups.first { $0.id == id } ?? [:] })
      ) {
        Text("Create group").tag("")
        ForEach(store.groups, id: \.id) { Text($0.title).tag($0.id) }
      }
      TextField(
        "Group name",
        text: Binding(get: { group["name"].text }, set: { group["name"] = .string($0) }))
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          ForEach(store.boxes, id: \.id) { box in
            Toggle(
              box["user"].text,
              isOn: Binding(
                get: { group["accounts"].list.contains(.string(box.id)) },
                set: { enabled in
                  let list = group["accounts"].list.filter { $0.text != box.id }
                  group["accounts"] = .array(enabled ? list + [.string(box.id)] : list)
                }))
          }
        }.frame(maxWidth: .infinity, alignment: .leading)
      }.frame(maxHeight: 200)
      if !error.isEmpty { Text(error).foregroundStyle(.orange) }
      HStack {
        if !group.id.isEmpty {
          Button("Remove…", role: .destructive) {
            if confirmAction("Remove group?", "All inboxes stay connected.", "Remove") {
              save(true)
            }
          }
        }
        Spacer()
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Button("Save") { save(false) }.keyboardShortcut(.defaultAction)
      }
    }.disabled(busy).padding(22).frame(width: 380)
  }
  func save(_ remove: Bool) {
    var items = store.groups.filter { $0.id != group.id }
    if !remove { items.append(group.with(["id": .string(group.id.or(newID()))])) }
    busy = true
    Task {
      defer { busy = false }
      do {
        try await store.saveGroups(items)
        dismiss()
      } catch { self.error = error.localizedDescription }
    }
  }
}

struct MailAutomation: View {
  let store: MailStore
  @Environment(\.dismiss) var dismiss
  @State private var busy = false
  @State private var result = ""
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("Inbox automation").font(.title2.bold())
      Text(
        "Share subjects and excerpts with the mail model to sort and draft replies. Automatic checks run about every 90 seconds. Provider fees may apply. Only you can send."
      ).foregroundStyle(.secondary)
      ScrollView {
        VStack(spacing: 12) {
          ForEach(store.boxes, id: \.id) { box in
            BoardCard(box["user"].text, "tray") {
              Text(
                box["last"].text.or(store.workspace["route"].text).or(
                  "Choose a mail model in AI defaults."))
              HStack {
                Button("Run once") { run("run", box) }.disabled(!box["canAutomate"].flag)
                if box["auto"].flag {
                  Button("Stop automation") { run("stop", box) }
                } else {
                  Button("Turn on automation") { run("enable", box) }.disabled(
                    !box["canAutomate"].flag)
                }
              }
              if !box["canAutomate"].flag {
                Text(
                  "Allow reading, sorting and drafts in Chat access. Gmail also requires account consent."
                )
              }
            }
          }
        }
      }
      if busy { ProgressView() }
      if !result.isEmpty { Text(result) }
      HStack {
        Button("AI defaults") {
          dismiss()
          store.board?.settings(.models)
        }
        Button("Chat access") {
          dismiss()
          store.board?.settings(.access)
        }
        Spacer()
        Button("Done") { dismiss() }.keyboardShortcut(.cancelAction)
      }
    }.disabled(busy).padding(22).frame(width: 460, height: 450)
  }
  func run(_ action: String, _ box: Payload) {
    busy = true
    Task {
      defer { busy = false }
      do {
        let reply = try await store.api.call(
          "mail/assistant", "POST",
          [
            "action": .string(action), "account": .string(box.id),
            "route": store.workspace["route"],
          ])
        result =
          action == "run"
          ? "\(reply["processed"].int) sorted · \(reply["drafts"].int) drafts saved"
          : "Automation updated"
        await store.load(fresh: true)
      } catch { result = error.localizedDescription }
    }
  }
}

struct ImportedMail: View {
  let store: MailStore
  @State private var q = ""
  @State private var mailbox = ""
  @State private var status = ""
  @State private var page = 0
  @State private var results: Payload = [:]
  @State private var current: Payload = .null
  @State private var request = ""
  let states = ["open", "waiting", "done", "spam", "draft"]
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        if current == .null {
          TextField("Search conversations", text: $q).textFieldStyle(.roundedBorder)
          HStack {
            Picker("Status", selection: $status) {
              Text("All").tag("")
              ForEach(states, id: \.self) { Text($0.capitalized).tag($0) }
            }
            Picker("Inbox", selection: $mailbox) {
              Text("All").tag("")
              ForEach(results["mailboxes"].list.map(\.text), id: \.self) { Text($0) }
            }
          }
          ForEach(results["items"].list, id: \.id) { item in
            BoardRow(
              title: item["subject"].text, detail: item["customer"].text, value: item["status"].text
            ) {
              store.board?.execute {
                current = try await store.api.call("history/" + item.id.segment)
              }
            }
            Divider()
          }
          HStack {
            Button("Previous") { page -= 1 }.disabled(page == 0)
            Text("Page \(page+1) · \(results["total"].int) conversations")
            Button("Next") { page += 1 }.disabled((page + 1) * 30 >= results["total"].int)
          }
        } else {
          conversation
        }
      }.padding(20).frame(maxWidth: 800)
    }.task(id: [q, status, mailbox, String(page), request]) {
      do {
        try await Task.sleep(for: .milliseconds(220))
        results = try await store.api.call(
          "history/search", "POST",
          [
            "q": .string(q), "mailbox": .string(mailbox), "status": .string(status),
            "page": .number(Double(page)),
          ])
      } catch { store.board?.report(error) }
    }.onChange(of: [q, status, mailbox]) { page = 0 }
  }
  private var conversation: some View {
    let path = "history/" + current.id.segment
    let body = Binding(
      get: { store.historyEdits[current.id] ?? current["draft"].text },
      set: { store.historyEdits[current.id] = $0 })
    return VStack(alignment: .leading, spacing: 14) {
      HStack {
        Button("Back") { current = .null }
        Text(current["subject"].text).font(.title2)
        Spacer()
        Menu(current["status"].text.capitalized) {
          ForEach(states, id: \.self) { state in
            Button(state.capitalized) {
              store.board?.execute {
                try await store.api.call(path + "/status", "PUT", ["status": .string(state)])
                current = .null
                request = newID()
              }
            }
          }
        }.fixedSize()
      }
      ForEach(current["messages"].list, id: \.id) { message in
        BoardCard(message["sender"].text, "envelope") {
          Text(message["text"].text).textSelection(.enabled)
        }
      }
      ForEach(current["files"].list, id: \.id) { file in
        Button(file["name"].text) {
          store.board?.download("history/files/" + file.id.segment, name: file["name"].text)
        }.disabled(file["missing"].int > 0)
      }
      if current["canReply"].flag {
        TextField("Reply", text: body, axis: .vertical).lineLimit(4...12)
        Button("Save draft") {
          let text = body.wrappedValue
          store.board?.execute("Draft saved") {
            try await store.api.call(path + "/draft", "POST", ["body": .string(text)])
            current["draft"] = .string(text)
          }
        }
      }
    }
  }
}
