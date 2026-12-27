import SwiftUI

// View-based table, fixed-height reusable cells. Reader changes only update
// selection. A new search/workspace revision is what reloads the table.
final class InboxTable: NSTableView, NSTableViewDelegate, NSTableViewDataSource {
  weak var store: MailStore?
  private var revision = -1
  private var applying = false
  private var checks = false
  private var checked = Set<String>()
  func configure(_ store: MailStore) {
    self.store = store
    store.table = self
    let column = NSTableColumn(identifier: .init("Mail"))
    column.resizingMask = .autoresizingMask
    addTableColumn(column)
    headerView = nil
    columnAutoresizingStyle = .lastColumnOnlyAutoresizingStyle
    rowHeight = 76
    intercellSpacing = NSSize(width: 0, height: 1)
    style = .inset
    backgroundColor = .clear
    allowsEmptySelection = true
    delegate = self
    dataSource = self
    setAccessibilityLabel("Messages")
  }
  func sync(_ version: Int, id: String, selecting: Bool, selected: Set<String>) {
    guard let store else { return }
    applying = true
    defer { applying = false }
    if revision != version || checks != selecting || checked != selected {
      revision = version
      checks = selecting
      checked = selected
      reloadData()
    }
    if let row = store.rows.firstIndex(where: { $0.id == id }), row != selectedRow {
      selectRowIndexes([row], byExtendingSelection: false)
      scrollRowToVisible(row)
    }
  }
  func numberOfRows(in tableView: NSTableView) -> Int { store?.rows.count ?? 0 }
  func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
    guard let store, store.rows.indices.contains(row) else { return nil }
    let id = NSUserInterfaceItemIdentifier("message")
    let cell = makeView(withIdentifier: id, owner: nil) as? InboxCell ?? InboxCell(frame: .zero)
    let entry = store.rows[row]
    cell.identifier = id
    cell.populate(entry, check: checks ? checked.contains(entry.id) : nil)
    return cell
  }
  override func mouseDown(with event: NSEvent) {
    let index = row(at: convert(event.locationInWindow, from: nil))
    guard index >= 0 else {
      super.mouseDown(with: event)
      return
    }
    window?.makeFirstResponder(self)
    store?.select(
      index, range: event.modifierFlags.contains(.shift),
      toggle: event.modifierFlags.contains(.command))
  }
  override func keyDown(with event: NSEvent) {
    guard let store else { return }
    switch event.keyCode {
    case 53: store.endSelection()
    case 0 where event.modifierFlags.contains(.command):
      store.selecting = true
      store.selection = Set(store.rows.map(\.id))
    case 125, 126:
      let next = selectedRow + (event.keyCode == 125 ? 1 : -1)
      guard store.rows.indices.contains(next) else { return }
      if store.selecting && !event.modifierFlags.contains(.shift) {
        store.chosen = store.rows[next].id
      } else {
        store.select(next, range: event.modifierFlags.contains(.shift))
      }
    case 49, 36: store.select(selectedRow, toggle: event.keyCode == 49)
    default: super.keyDown(with: event)
    }
  }
  func tableViewSelectionDidChange(_ notification: Notification) {
    if !applying && selectedRow >= 0 { store?.select(selectedRow) }
  }
}

private final class InboxCell: NSTableCellView {
  let sender = NSTextField(labelWithString: "")
  let subject = NSTextField(labelWithString: "")
  let preview = NSTextField(labelWithString: "")
  let time = NSTextField(labelWithString: "")
  let mark = NSImageView()
  override init(frame: NSRect) {
    super.init(frame: frame)
    for field in [sender, subject, preview, time] {
      field.lineBreakMode = .byTruncatingTail
      field.maximumNumberOfLines = 1
      addSubview(field)
    }
    preview.font = .systemFont(ofSize: 12)
    time.font = .systemFont(ofSize: 11)
    time.alignment = .right
    preview.textColor = .secondaryLabelColor
    time.textColor = .secondaryLabelColor
    addSubview(mark)
  }
  required init?(coder: NSCoder) { nil }
  func populate(_ row: MailEntry, check: Bool?) {
    sender.stringValue = row.sender
    sender.font = .systemFont(ofSize: 13, weight: row.item["unread"].flag ? .bold : .medium)
    subject.stringValue = row.subject
    preview.stringValue = row.preview
    time.stringValue = row.stamp
    let icon =
      check.map { $0 ? "checkmark.square.fill" : "square" }
      ?? (row.item["unread"].flag
        ? "circle.fill" : !row.item["files"].list.isEmpty ? "paperclip" : "")
    mark.image =
      icon.isEmpty
      ? nil
      : NSImage(
        systemSymbolName: icon,
        accessibilityDescription: check.map { $0 ? "Selected" : "Unselected" }
          ?? (icon == "circle.fill" ? "Unread" : "Attachment"))
    mark.contentTintColor = icon == "circle.fill" ? .controlAccentColor : .secondaryLabelColor
    needsLayout = true
  }
  override func layout() {
    super.layout()
    let w = max(60, bounds.width - 38)
    mark.frame = NSRect(x: 4, y: 51, width: 15, height: 15)
    sender.frame = NSRect(x: 24, y: 49, width: w - 58, height: 18)
    time.frame = NSRect(x: 24 + w - 56, y: 50, width: 56, height: 16)
    subject.frame = NSRect(x: 24, y: 29, width: w, height: 18)
    preview.frame = NSRect(x: 24, y: 10, width: w, height: 17)
  }
}

private struct MailTableView: NSViewRepresentable {
  let store: MailStore
  let version: Int
  let chosen: String
  let selecting: Bool
  let selection: Set<String>
  func makeNSView(context: Context) -> NSScrollView {
    let scroll = NSScrollView()
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    let table = InboxTable()
    table.configure(store)
    scroll.documentView = table
    return scroll
  }
  func updateNSView(_ view: NSScrollView, context: Context) {
    (view.documentView as? InboxTable)?.sync(
      version, id: chosen, selecting: selecting, selected: selection)
  }
}

// Keep the reader in its own hosting view. An AppKit table click can set
// its root immediately, without rebuilding the list or waiting a display tick.
struct ReaderContent: View {
  let row: MailEntry
  let store: MailStore
  let board: NativeBoard
  let compact: Bool
  let version: Int
  var detail = ReaderState()
  var body: some View {
    MessageReader(row: row, store: store, board: board, compact: compact, detail: detail)
      .environment(
        \.openURL,
        OpenURLAction { url in
          board.open(url.absoluteString)
          return .handled
        }
      )
      #if LOGIOS_TEST
        .onChange(of: row.id, initial: true) { MacTest.rendered = row.id }
      #endif
  }
}

private struct ReaderPane: NSViewRepresentable {
  let row: MailEntry
  let store: MailStore
  let board: NativeBoard
  let compact: Bool
  let version: Int
  var content: ReaderContent {
    ReaderContent(row: row, store: store, board: board, compact: compact, version: version)
  }
  func makeNSView(context: Context) -> NSHostingView<ReaderContent> {
    let host = NSHostingView(rootView: content)
    host.sizingOptions = []
    store.reader = host
    return host
  }
  func updateNSView(_ host: NSHostingView<ReaderContent>, context: Context) {
    if host.rootView.row.id != row.id || host.rootView.version != version
      || host.rootView.compact != compact
    {
      var next = content
      if host.rootView.row.id == row.id { next.detail = host.rootView.detail }
      host.rootView = next
    }
  }
}

struct InboxView: View {
  @Bindable var store: MailStore
  let board: NativeBoard
  @FocusState private var searching: Bool
  var body: some View {
    GeometryReader { geo in
      let narrow = geo.size.width < 720
      VStack(spacing: 0) {
        toolbar(narrow)
        Divider()
        if store.folder == "History" {
          ImportedMail(store: store)
        } else if store.workspace == .null && store.loading {
          ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if store.boxes.isEmpty {
          ContentUnavailableView {
            Label("No connected inboxes", systemImage: "tray")
          } actions: {
            Button("Connect an inbox") { board.settings(.services, service: "mail") }
          }
        } else if store.folder == "Focus" {
          FocusMail(board: board, store: store)
        } else {
          HStack(spacing: 0) {
            if !narrow || !store.reading || store.selecting || store.active == nil {
              list.frame(width: narrow ? nil : min(400, max(305, geo.size.width * 0.35)))
            }
            if !narrow { Divider() }
            if store.selecting && !narrow {
              selectedSummary.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if !narrow || (store.reading && !store.selecting) {
              if let row = store.active {
                ReaderPane(
                  row: row, store: store, board: board, compact: narrow, version: store.version)
              } else if !narrow {
                ContentUnavailableView("No message selected", systemImage: "envelope.open").frame(
                  maxWidth: .infinity, maxHeight: .infinity)
              }
            }
          }
        }
        if !store.notice.isEmpty {
          Divider()
          HStack {
            Text(store.notice)
            Spacer()
            Button("Undo") { Task { await store.undo() } }.disabled(store.saving)
            Button("Dismiss", systemImage: "xmark") { store.notice = "" }.labelStyle(.iconOnly)
          }.padding(12)
        }
      }
    }
    .sheet(isPresented: $store.groupEditor) { InboxGroups(store: store) }
    .sheet(isPresented: $store.automation) { MailAutomation(store: store) }
    .sheet(isPresented: Binding(get: { store.draft != nil }, set: { if !$0 { store.draft = nil } }))
    {
      if let draft = store.draft { MailComposer(store: store, initial: draft) }
    }
    .task { await store.load() }
  }
  private func toolbar(_ narrow: Bool) -> some View {
    HStack(spacing: 10) {
      Picker("Folder", selection: $store.folder) {
        ForEach(
          ["Inbox", "All mail", "Archive", "Drafts", "Sent", "Done", "Focus"]
            + (board.overview["history"] != .null ? ["History"] : []), id: \.self
        ) { Text($0) }
      }.labelsHidden().frame(maxWidth: 130)
      if !["Focus", "History"].contains(store.folder) {
        Picker("Inboxes", selection: $store.account) {
          Text("All inboxes").tag("")
          ForEach(store.groups, id: \.id) { Text($0["name"].text).tag($0.id) }
          Divider()
          ForEach(store.boxes, id: \.id) {
            Text($0["user"].text + ($0["online"].flag ? "" : " · Offline")).tag($0.id)
          }
        }.labelsHidden().frame(maxWidth: 245)
      }
      Spacer(minLength: 0)
      if store.loading || store.searching { ProgressView().controlSize(.small) }
      Menu {
        Button("Manage groups") { store.groupEditor = true }.disabled(store.boxes.isEmpty)
        Button("Inbox automation") { store.automation = true }.disabled(store.boxes.isEmpty)
        Button("Connect or edit inboxes") { board.settings(.services, service: "mail") }
        Button("Ask about mail") { board.ask("What needs me in my inboxes?") }
        Button("Chat access") { board.settings(.access) }
        Button("Refresh Mail") { Task { await store.load(fresh: true) } }
      } label: {
        Label("Mail options", systemImage: "ellipsis.circle")
      }.menuStyle(.borderlessButton).fixedSize().labelStyle(.iconOnly)
      Button {
        store.compose()
      } label: {
        HStack {
          Image(systemName: "square.and.pencil")
          if !narrow { Text("Compose") }
        }
      }.keyboardShortcut("n").accessibilityLabel("Compose")
    }.padding(.horizontal, 14).frame(height: 46)
  }
  private var list: some View {
    VStack(spacing: 9) {
      HStack {
        TextField("Search mail", text: $store.query).focused($searching).textFieldStyle(
          .roundedBorder
        )
        .onSubmit { Task { await store.search(reset: true) } }
        .overlay(alignment: .trailing) {
          if !store.query.isEmpty {
            Button("Clear", systemImage: "xmark.circle.fill") {
              store.query = ""
              if store.provider { Task { await store.search(reset: true) } }
            }.buttonStyle(.plain).labelStyle(.iconOnly).padding(.trailing, 6)
          }
        }
        Button("Find", systemImage: "magnifyingglass") { searching = true }.keyboardShortcut("f")
          .labelStyle(.iconOnly)
        Menu {
          Picker("Filter", selection: $store.filter) {
            ForEach(
              ["All", "Unread", "Attachments", "With draft"]
                + (store.folder == "Done" ? ["Waiting", "Completed"] : []), id: \.self
            ) { Text($0) }
          }
        } label: {
          Image(
            systemName: store.filter == "All"
              ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
        }
        .menuStyle(.borderlessButton).fixedSize().accessibilityLabel("Filter messages")
      }.padding(.horizontal, 12)
      if store.folder == "Inbox" && store.term.isEmpty {
        Picker("Priority", selection: $store.bucket) {
          Text("Needs you").tag("needs")
          Text("FYI").tag("fyi")
          Text("All").tag("all")
        }.labelsHidden().pickerStyle(.segmented).padding(.horizontal, 12)
      }
      if !store.term.isEmpty {
        Text("Provider results for “\(store.term)”").font(.caption).lineLimit(1)
      }
      if !store.gaps.isEmpty || store.boxes.contains(where: { !$0["online"].flag }) {
        Text(
          "Unavailable · "
            + (store.gaps + store.boxes.filter { !$0["online"].flag }.map { $0["user"].text })
            .joined(separator: ", ")
        )
        .font(.caption).foregroundStyle(.orange).lineLimit(3).padding(.horizontal, 12)
      }
      if store.selecting {
        selectionBar
      } else {
        HStack {
          Text("\(store.rows.count) messages").foregroundStyle(.secondary)
          Spacer()
          if store.folder != "Drafts" && store.folder != "Sent" {
            Button("Select") {
              store.selecting = true
              store.anchor = nil
            }.disabled(store.rows.isEmpty)
          }
        }.padding(.horizontal, 14)
      }
      if store.rows.isEmpty {
        ContentUnavailableView(
          "No messages", systemImage: "tray",
          description: Text(
            store.query.isEmpty
              ? "Try another folder or filter." : "Press Return to search your provider."))
      } else {
        MailTableView(
          store: store, version: store.version, chosen: store.chosen, selecting: store.selecting,
          selection: store.selection)
      }
      if store.hasMore && store.folder != "Drafts" {
        Button("Load older mail") { Task { await store.search(reset: false) } }.disabled(
          store.searching
        ).padding(.bottom, 10)
      }
    }.padding(.top, 12).frame(maxWidth: .infinity, maxHeight: .infinity).background(
      Color(white: 0.042))
  }
  private var marked: [MailEntry] {
    store.rows.filter { store.selection.contains($0.id) && !$0.outgoing }
  }
  private var selectionBar: some View {
    HStack {
      Button("All") { store.selection = Set(store.rows.filter { !$0.outgoing }.map(\.id)) }
      Text("\(store.selection.count)")
      Spacer()
      if marked.contains(where: { $0.item["state"] == "open" }) {
        Button("Done") {
          let items = marked.filter { $0.item["state"] == "open" }
          Task { await store.change(items, to: "done") }
        }
      }
      if marked.contains(where: { $0.item["state"] != "open" }) {
        Button("Reopen") {
          let items = marked.filter { $0.item["state"] != "open" }
          Task { await store.change(items, to: "open") }
        }
      }
      Button("Cancel") { store.endSelection() }.keyboardShortcut(.cancelAction)
    }.disabled(store.saving).padding(.horizontal, 10)
  }
  private var selectedSummary: some View {
    ContentUnavailableView(
      "\(store.selection.count) selected", systemImage: "checkmark.circle",
      description: Text("Click messages or Shift-click a range."))
  }
}
