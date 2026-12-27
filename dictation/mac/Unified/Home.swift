import Charts
import SwiftUI

extension NativeBoard {
  func layout(_ column: String) -> DashboardCards {
    layouts[column] ?? DashboardCards(order: DashboardCards.columns[column] ?? [], hidden: [])
  }
  func arrange(_ column: String, _ change: (inout DashboardCards) -> Void) {
    var cards = layout(column)
    change(&cards)
    if cards.save(column, host: host, defaults: defaults) { layouts[column] = cards }
  }
  func saveWidget(id: String, title: String, source: String, size: String) async throws {
    widgets = try await api.call(
      "widgets/" + id.segment, "PUT",
      [
        "title": .string(title), "html": .string(source), "size": .string(size),
      ])
  }
  func arrangeWidgets(_ slots: [Payload]) async throws {
    widgets = try await api.call("home/widgets", "PUT", ["items": .array(slots)])
  }
  func moveWidget(_ id: String, to target: String) async throws {
    var items = widgets["home"].list
    guard let from = items.firstIndex(where: { $0.id == id }),
      let to = items.firstIndex(where: { $0.id == target }), from != to
    else { return }
    let moving = items.remove(at: from)
    items.insert(moving, at: to)
    try await arrangeWidgets(items)
  }
  func widgetAI(_ prompt: String, id: String, size: String) async throws {
    let run = newID()
    try await api.call(
      "widgets/ask", "POST",
      [
        "widget": .string(id), "text": .string(prompt), "id": .string(run), "size": .string(size),
      ])
    var failed = false
    try await api.follow("chat/runs/" + run, .null, run: run, resume: true) { event in
      failed = event["failed"].flag || event["stopped"].flag
    }
    guard !failed else { throw BoardError("Widget generation failed. Check AI defaults.") }
    widgets = try await api.call("widgets")
  }
}

struct HomeView: View {
  @Bindable var board: NativeBoard
  private var snap: Payload { board.snapshot }
  private var overview: Payload { board.overview }
  private var mail: Bool { overview["services"].list.contains { $0.id == "mail" } }
  @State private var dragScope = newID()
  @State private var savingLayout = false
  @State private var cleared = ""
  @State private var pinning = false
  @State private var briefing = false

  var body: some View {
    GeometryReader { geo in
      let wide = geo.size.width > 760
      ScrollView {
        VStack(spacing: 18) {
          HStack {
            Text(Date.now.formatted(.dateTime.weekday(.wide).day().month(.wide))).font(
              .title.weight(.medium))
            Spacer()
            if wide { Text(snap["generatedAt"].when).foregroundStyle(.secondary) }
            Button(
              board.editHome ? "Done" : "Edit Home",
              systemImage: board.editHome ? "checkmark" : "slider.horizontal.3"
            ) {
              board.editHome.toggle()
            }.boardAction()
          }
          if board.editHome {
            widgetGallery
          } else {
            if mail || overview["reports"].flag { HomeSummary(board: board) }
            if !slots.isEmpty { widgets }
          }
          let layout =
            wide
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 16))
            : AnyLayout(VStackLayout(spacing: 16))
          layout {
            column("Main")
            column("Side").frame(width: wide ? min(380, geo.size.width * 0.34) : nil)
          }
        }.padding(wide ? 26 : 15).frame(maxWidth: 1320).frame(maxWidth: .infinity)
      }
    }
    .boardSheet(
      isPresented: Binding(
        get: { board.widgetEditor != nil }, set: { if !$0 { board.widgetEditor = nil } })
    ) {
      WidgetEditor(board: board, widget: board.widgetEditor ?? .null)
    }
  }

  private func column(_ name: String) -> some View {
    let layout = board.layout(name)
    return VStack(alignment: .leading, spacing: 15) {
      ForEach(Array(layout.order.enumerated()), id: \.element) { index, title in
        let hidden = layout.hidden.contains(title)
        if board.editHome {
          HStack {
            Image(systemName: "line.3.horizontal").foregroundStyle(.secondary)
              .draggable(dragScope + name + title).help("Drag to reorder")
            Text(title).foregroundStyle(hidden ? .secondary : .primary)
            Spacer()
            ArrangeButtons(index: index, count: layout.order.count) { i in
              board.arrange(name) { $0.order.swapAt(index, i) }
            }
            Button(hidden ? "Show" : "Hide", systemImage: hidden ? "plus.circle" : "minus.circle") {
              board.arrange(name) {
                if hidden { $0.hidden.removeAll { $0 == title } } else { $0.hidden.append(title) }
              }
            }.help(hidden ? "Show on Home" : "Remove from Home")
          }.padding(12).background(
            .white.opacity(0.06), in: RoundedRectangle(cornerRadius: 14, style: .continuous)
          )
          .dropDestination(for: String.self) { values, _ in
            guard
              let from = layout.order.firstIndex(where: { dragScope + name + $0 == values.first }
              ),
              from != index
            else { return false }
            board.arrange(name) {
              let item = $0.order.remove(at: from)
              $0.order.insert(item, at: index)
            }
            return true
          }
        } else if !hidden {
          card(title)
        }
      }
    }.frame(maxWidth: .infinity)
  }

  @ViewBuilder private func card(_ title: String) -> some View {
    switch title {
    case "Briefing" where mail:
      BoardCard("Briefing", "text.alignleft") {
        let digest = snap["digest"]
        if digest == .null {
          Text("Refresh to see a summary of your inbox and services.").foregroundStyle(.secondary)
        } else {
          Text(digest["headline"].text).font(.title3.weight(.medium))
          ForEach(digest["items"].list, id: \.id) { item in
            BoardRow(title: item.title, detail: item["why"].text, value: item["from"].text) {
              board.inbox.open(item.id)
            }
          }
          Text(digest["rest"].text).foregroundStyle(.secondary)
        }
        HStack {
          Button(briefing ? "Refreshing…" : "Refresh briefing") {
            briefing = true
            board.execute {
              defer { briefing = false }
              self.board.snapshot["digest"] = try await self.board.api.call("digest", "POST")
            }
          }.disabled(briefing).boardAction()
          Button("Schedule") { board.settings(.preferences) }.boardAction()
        }
      }
    case "Queue" where mail:
      BoardCard("Needs you", "tray") {
        if snap["mailCounts"]["needs"].int == 0 {
          Text(
            snap["sources"]["mail"]["ok"].flag
              ? "No messages need a reply." : "Check the connection to your inboxes."
          ).foregroundStyle(.secondary)
        }
        ForEach(snap["mails"].list.filter { $0["bucket"] == "needs" }.prefix(5), id: \.id) {
          message in
          BoardRow(
            title: message["subject"].text, detail: message["from"].text,
            value: message["receivedAt"].when
          ) { board.inbox.open(message.id) }
        }
        Button("Open Mail") { board.go(.mail) }.boardAction()
      }
    case "Connections", "Monitoring":
      let side = ["kuma", "restic", "proxmox", "homeassistant"]
      let panels = overview["panels"].fields
      ForEach(
        panels.keys.sorted().filter { side.contains($0) == (title == "Monitoring") }, id: \.self
      ) { key in
        let panel = overview["panels"][key]
        BoardCard(panel.title, "link") {
          ForEach(
            Array((panel["shortcut"].flag ? [] : panel["rows"].list).enumerated()), id: \.offset
          ) { _, row in
            let link = row["href"].text.or(panel["href"].text)
            BoardRow(
              title: row.title, detail: row["note"].text,
              value: row["value"] == "↗" ? "" : row["value"].text.or(row["due"].when),
              symbol: link.isEmpty ? "gearshape" : "arrow.up.right"
            ) {
              if link.isEmpty { board.settings(.services, service: key) } else { board.open(link) }
            }
          }
          HStack {
            if !panel["href"].text.isEmpty {
              Button("Open") { board.open(panel["href"].text) }.boardAction()
            }
            Button("Manage") { board.settings(.services, service: key) }.boardAction()
          }
        }
      }
    case "Threads" where !snap["threads"].list.isEmpty:
      BoardCard("Recent threads", "chevron.left.forwardslash.chevron.right") {
        ForEach(snap["threads"].list.prefix(4), id: \.id) { row in
          BoardRow(title: row.title, detail: row["project"].text, value: row["status"].text) {
            board.thread = row
            board.go(.code)
          }
        }
      }
    case "Services":
      BoardCard("Services", "square.grid.2x2") {
        ForEach(overview["apps"].list, id: \.id) { app in
          HStack {
            BoardRow(title: app.title, detail: "Installed · Finish setup", symbol: "gearshape") {
              board.settings(.services, service: app.id)
            }
            if !app["url"].text.isEmpty {
              Button("Open") { board.open(app["url"].text) }.boardAction()
            }
          }
        }
        ForEach(overview["services"].list, id: \.id) { service in
          HStack {
            HealthDot(up: service["status"] == "up")
            BoardRow(
              title: service.title, detail: service["detail"].text, value: service["status"].text
            ) {
              if service.id == "chatgpt" {
                board.settings(.models)
              } else {
                board.settings(.services, service: service.id)
              }
            }
            if !service["launchUrl"].text.isEmpty {
              Button("Open", systemImage: "arrow.up.right") {
                board.open(service["launchUrl"].text)
              }.labelStyle(.iconOnly)
            }
          }
        }
        HStack {
          Button("Add services", systemImage: "plus") { board.settings(.services) }.boardAction()
          Button("Set up with AI", systemImage: "sparkles") { board.setupTools() }.boardAction()
        }
      }
    case "Quick note":
      BoardCard(title, "square.and.pencil") {
        TextField("Write a note", text: $board.note, axis: .vertical).lineLimit(2...8)
          .textFieldStyle(.plain).disabled(pinning)
        if board.note.count > 300 {
          Text("Pin up to 300 characters. Shorten this note or copy the full text.")
            .foregroundStyle(.secondary)
        }
        HStack {
          NoteVoiceControls(board: board).disabled(pinning)
          Spacer()
          if board.voice.destination != .note {
            Menu {
              Button("Copy note", systemImage: "doc.on.doc") { copyText(board.note) }.disabled(
                board.note.isEmpty)
              Button("Clear note", systemImage: "xmark.circle") {
                cleared = board.note
                board.note = ""
              }.disabled(board.note.isEmpty)
              if !cleared.isEmpty {
                Button("Undo clear", systemImage: "arrow.uturn.backward") {
                  board.note = cleared + (board.note.isEmpty ? "" : "\n" + board.note)
                  cleared = ""
                }
              }
            } label: {
              Label("Note actions", systemImage: "ellipsis.circle")
            }
            .labelStyle(.iconOnly).menuStyle(.borderlessButton).fixedSize().disabled(pinning)
            Button("Pin to Home", systemImage: "pin") {
              let text = board.note.boardTrim
              pinning = true
              board.execute {
                defer { pinning = false }
                let source = text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(
                  of: "<", with: "&lt;"
                ).replacingOccurrences(of: ">", with: "&gt;")
                try await board.saveWidget(
                  id: newID(), title: String(text.prefix(40)),
                  source: "<p>" + source.replacingOccurrences(of: "\n", with: "</p><p>") + "</p>",
                  size: text.count > 130 ? "large" : "medium")
                if board.note.boardTrim == text { board.note = "" }
              }
            }.disabled(board.note.boardTrim.isEmpty || board.note.count > 300 || pinning)
          }
        }
      }
    case "Machines":
      BoardCard(title, "desktopcomputer") {
        ForEach(snap["machines"].list.prefix(4), id: \.id) { m in
          HStack {
            HealthDot(up: m["online"].flag)
            BoardRow(
              title: m.title,
              value: m["stats"]["cpuFraction"] == .null
                ? m["os"].text
                : m["stats"]["cpuFraction"].value.formatted(.percent.precision(.fractionLength(0)))
                  + " CPU"
            ) {
              board.machine = m
              board.go(.machines)
            }
          }
        }
        Button("Connect a machine") { board.settings(.machines) }.boardAction()
      }
    case "Shortcuts":
      BoardCard(title, "command") {
        if mail {
          BoardRow(title: "Open inbox", symbol: "tray") { board.inbox.showFolder("Inbox") }
        }
        BoardRow(
          title: mail ? "Compose email" : "Add an inbox",
          symbol: mail ? "square.and.pencil" : "plus.circle"
        ) {
          guard mail else {
            board.settings(.services, service: "mail")
            return
          }
          board.go(.mail)
          board.inbox.compose()
        }
        if mail {
          BoardRow(title: "Saved drafts", symbol: "doc.text") { board.inbox.showFolder("Drafts") }
          BoardRow(title: "Inbox automation", symbol: "slider.horizontal.3") {
            board.inbox.showFolder("Inbox")
            board.execute {
              await board.inbox.load()
              guard board.page == .mail, board.dashboard?.canInteract(board) == true else { return }
              if !board.inbox.boxes.isEmpty { board.inbox.automation = true }
            }
          }
        }
        if overview["schedule"]["times"].list.isEmpty {
          BoardRow(title: "Schedule a briefing", symbol: "calendar.badge.clock") {
            board.settings(.preferences)
          }
        }
        BoardRow(title: "Ask Logios", value: "⌘J", symbol: "bubble.left") { board.ask() }
        BoardRow(title: "New widget", symbol: "plus") { board.widgetEditor = [:] }
        BoardRow(title: "AI defaults", symbol: "slider.horizontal.3") { board.settings(.models) }
      }
    case "Limits":
      BoardCard("Usage limits", "gauge.with.dots.needle.67percent") {
        ForEach(snap["subscriptions"].list, id: \.id) { sub in LimitSummary(sub: sub) }
        Button("Manage plans") { board.plans = true }.boardAction()
      }
    case "Usage" where overview["reports"].flag:
      BoardCard("Token usage", "chart.bar") {
        UsageChart(days: snap["usage"].list)
        Button("View Code") { board.go(.code) }.boardAction()
      }
    case "Inbox" where mail:
      BoardCard("Inbox", "envelope") {
        ForEach(["needs", "fyi"], id: \.self) { key in
          BoardRow(
            title: key == "needs" ? "Needs you" : "FYI", value: "\(snap["mailCounts"][key].int)"
          ) {
            board.inbox.showFolder("Inbox", bucket: key)
          }
        }
        ForEach(snap["handled"].list, id: \.id) { group in
          BoardRow(title: group.title, value: "\(group["count"].int)") {
            board.inbox.showFolder("Done", filter: group.id == "waiting" ? "Waiting" : "Completed")
          }
        }
      }
    default: EmptyView()
    }
  }

  private var slots: [Payload] { board.widgets["home"].list }
  private var library: [Payload] { board.widgets["widgets"].list }
  private var widgets: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 264), spacing: 16)], spacing: 16) {
      ForEach(slots, id: \.id) { slot in
        if let widget = library.first(where: { $0.id == slot.id }) {
          Button {
            board.widgetEditor = widget.with(["size": slot["size"]])
          } label: {
            WidgetImage(api: board.api, item: widget, size: slot["size"].text)
          }.buttonStyle(.plain).accessibilityLabel(widget.title).help("Edit " + widget.title)
        }
      }
    }
  }
  private var widgetGallery: some View {
    BoardCard("Widgets", "square.grid.2x2") {
      ForEach(
        Array((slots + library.filter { w in !slots.contains { $0.id == w.id } }).enumerated()),
        id: \.element.id
      ) { index, slot in
        if let widget = library.first(where: { $0.id == slot.id }) {
          HStack {
            if index < slots.count {
              Image(systemName: "line.3.horizontal").foregroundStyle(.secondary)
                .draggable(dragScope + slot.id).help("Drag to reorder")
              WidgetImage(api: board.api, item: widget, size: slot["size"].text)
                .frame(width: 50, height: 45).accessibilityHidden(true)
            }
            Button(widget.title) { board.widgetEditor = widget.with(["size": slot["size"]]) }
              .lineLimit(1)
            Spacer()
            if index < slots.count {
              ArrangeButtons(index: index, count: slots.count) { i in
                let target = slots[i].id
                saveLayout { try await board.moveWidget(slot.id, to: target) }
              }
              Button("Remove", systemImage: "minus.circle") {
                saveLayout { try await board.arrangeWidgets(slots.filter { $0.id != slot.id }) }
              }.labelStyle(.iconOnly).help("Remove from Home")
            } else {
              Button("Add") {
                saveLayout {
                  try await board.arrangeWidgets(slots + [slot.picking(["id", "size"])])
                }
              }
            }
            Button("Delete", systemImage: "trash", role: .destructive) {
              guard
                confirmAction(
                  "Delete \(widget.title)?", "Remove this widget from all devices.", "Delete")
              else { return }
              saveLayout {
                board.widgets = try await board.api.call("widgets/" + widget.id.segment, "DELETE")
              }
            }.labelStyle(.iconOnly).help("Delete widget")
          }.contentShape(Rectangle()).dropDestination(for: String.self) { values, _ in
            guard index < slots.count, !savingLayout,
              let source = slots.first(where: { dragScope + $0.id == values.first }),
              source.id != slot.id
            else { return false }
            saveLayout { try await board.moveWidget(source.id, to: slot.id) }
            return true
          }
        }
      }
      HStack {
        Button("New widget", systemImage: "plus") { board.widgetEditor = [:] }
        if savingLayout { ProgressView().controlSize(.small) }
      }
    }.disabled(savingLayout)
  }
  private func saveLayout(_ work: @escaping @MainActor () async throws -> Void) {
    guard !savingLayout else { return }
    savingLayout = true
    board.execute {
      defer { savingLayout = false }
      try await work()
    }
  }
}

private struct HomeSummary: View {
  let board: NativeBoard
  private var snap: Payload { board.snapshot }
  private var maxUsage: (String, Payload)? {
    snap["subscriptions"].list.filter { !$0["paused"].flag && $0["connected"] != .bool(false) }
      .flatMap { plan in plan["windows"].list.map { (plan.title, $0) } }
      .max { $0.1["used"].value < $1.1["used"].value }
  }
  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 20) { summary }.fixedSize()
      VStack(alignment: .leading, spacing: 9) { summary }
    }
    .font(.callout).monospacedDigit().foregroundStyle(.secondary).buttonStyle(.plain)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
  @ViewBuilder private var summary: some View {
    let count = snap["mailCounts"]["needs"].int
    if count > 0 {
      Button("\(count) need attention", systemImage: "tray") { board.inbox.showFolder("Inbox") }
    }
    if board.overview["reports"].flag {
      let running = snap["threads"].list.filter { $0["status"] == "running" }.count
      Button("\(running) running", systemImage: "play.circle") { board.go(.code) }
      if let day = snap["usage"].list.first(where: {
        Calendar.current.isDateInToday($0["date"].date)
      }) {
        let tokens = day["tokens"].fields.values.reduce(0.0) { $0 + $1.value }
        Button(
          tokens.formatted(.number.notation(.compactName)) + " tokens today",
          systemImage: "chart.bar"
        ) { board.go(.code) }
      }
    }
    if let (plan, window) = maxUsage {
      Button(
        "\(window["used"].value.formatted(.percent)) · \(plan) \(window["label"].text)",
        systemImage: "gauge"
      ) {
        board.plans = true
      }.help("Resets " + window["resetsAt"].when)
    }
  }
}

struct ArrangeButtons: View {
  let index: Int, count: Int
  let move: (Int) -> Void
  var body: some View {
    Button("Move earlier", systemImage: "chevron.up") { move(index - 1) }.disabled(index == 0)
      .labelStyle(.iconOnly)
    Button("Move later", systemImage: "chevron.down") { move(index + 1) }.disabled(
      index + 1 == count
    ).labelStyle(.iconOnly)
  }
}

struct HealthDot: View {
  let up: Bool
  var body: some View {
    Circle().fill(up ? Color.green : .orange).frame(width: 7, height: 7).accessibilityLabel(
      up ? "Online" : "Offline")
  }
}

private struct WidgetImage: View {
  let api: DashboardAPI, item: Payload, size: String
  @State private var image: NSImage?
  @State private var failed = false
  var body: some View {
    Group {
      if let image {
        Image(nsImage: image).resizable().scaledToFit()
      } else if failed {
        Text("Couldn’t load " + item.title)
      } else {
        ProgressView()
      }
    }.frame(maxWidth: size == "small" ? 170 : 364, maxHeight: size == "large" ? 382 : 170)
      .clipShape(RoundedRectangle(cornerRadius: 14))
      .task(id: item["version"].text + size) {
        do {
          image = NSImage(
            data: try await api.data(
              "widgets/\(item.id.segment)/image?family=\(size.segment)&scheme=dark"))
          failed = image == nil
        } catch { failed = true }
      }
  }
}

struct WidgetEditor: View {
  let board: NativeBoard, widget: Payload
  @Environment(\.dismiss) var dismiss
  @State private var title = ""
  @State private var source = ""
  @State private var prompt = ""
  @State private var size = "medium"
  @State private var error = ""
  @State private var busy = false
  @State private var preview: NSImage?
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(widget.id.isEmpty ? "New widget" : "Edit widget").font(.title2.bold())
      Picker("Size", selection: $size) {
        ForEach(["small", "medium", "large"], id: \.self) { Text($0.capitalized).tag($0) }
      }.pickerStyle(.segmented)
      TextField("Title", text: $title)
      Text("Enter text or simple markup. Preview to see how it fits.").font(.callout)
        .foregroundStyle(.secondary)
      TextEditor(text: $source).font(.body.monospaced()).frame(height: 110).accessibilityLabel(
        "Widget text or markup")
      if let preview { Image(nsImage: preview).resizable().scaledToFit().frame(maxHeight: 150) }
      TextField("Describe a change for AI", text: $prompt, axis: .vertical).lineLimit(1...4)
      if !prompt.isEmpty {
        Text(
          "AI receives your request and the previously saved widget. Generating replaces the content."
        ).font(.caption).foregroundStyle(.secondary)
      }
      if !error.isEmpty { Text(error).foregroundStyle(.orange) }
      HStack {
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Spacer()
        if busy { ProgressView().controlSize(.small) }
        Button("Preview") {
          perform {
            let body: Payload = ["html": .string(source), "scheme": "dark", "size": .string(size)]
            preview = NSImage(
              data: try await board.api.data(
                "widgets/preview", method: "POST", body: JSONEncoder().encode(body)))
          }
        }.disabled(source.boardTrim.isEmpty)
        Button(prompt.boardTrim.isEmpty ? "Save" : "Generate & save") {
          perform {
            if prompt.boardTrim.isEmpty {
              try await board.saveWidget(
                id: widget.id.or(newID()), title: title.or(String(source.prefix(40))),
                source: source, size: size)
            } else {
              try await board.widgetAI(prompt, id: widget.id, size: size)
            }
            dismiss()
          }
        }.disabled(source.boardTrim.isEmpty && prompt.boardTrim.isEmpty).keyboardShortcut(
          .defaultAction)
      }
    }.disabled(busy).padding(20).frame(width: 430).interactiveDismissDisabled(busy)
      .task {
        title = widget.title
        size = widget["size"].text.or("medium")
        if !widget.id.isEmpty {
          perform {
            source = try await board.api.call("widgets/" + widget.id.segment + "/source")["html"]
              .text
          }
        }
      }
  }
  func perform(_ job: @escaping @MainActor () async throws -> Void) {
    busy = true
    error = ""
    Task {
      defer { busy = false }
      do { try await job() } catch { self.error = error.localizedDescription }
    }
  }
}
