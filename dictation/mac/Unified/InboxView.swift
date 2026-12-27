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
    rowHeight = 80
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
  func tableView(_ tableView: NSTableView, rowViewForRow row: Int) -> NSTableRowView? {
    let id = NSUserInterfaceItemIdentifier("inboxRow")
    let view = makeView(withIdentifier: id, owner: nil) as? InboxRow ?? InboxRow(frame: .zero)
    view.identifier = id
    return view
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

private final class InboxRow: NSTableRowView {
  override var interiorBackgroundStyle: NSView.BackgroundStyle { .normal }

  override func drawSelection(in dirtyRect: NSRect) {
    let shape = NSBezierPath(roundedRect: bounds.insetBy(dx: 9, dy: 1), xRadius: 13, yRadius: 13)
    let highContrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
    NSColor.white.withAlphaComponent(highContrast ? 0.22 : 0.105).setFill()
    shape.fill()
    NSColor.white.withAlphaComponent(highContrast ? 0.45 : 0.065).setStroke()
    shape.lineWidth = 1
    shape.stroke()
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
    subject.font = .systemFont(ofSize: 13, weight: .medium)
    subject.textColor = NSColor(white: 0.84, alpha: 1)
    preview.font = .systemFont(ofSize: 12.5)
    time.font = .systemFont(ofSize: 11.5)
    time.alignment = .right
    preview.textColor = NSColor(white: 0.60, alpha: 1)
    time.textColor = NSColor(white: 0.62, alpha: 1)
    addSubview(mark)
  }
  required init?(coder: NSCoder) { nil }
  func populate(_ row: MailEntry, check: Bool?) {
    sender.stringValue = row.sender
    sender.font = .systemFont(ofSize: 14, weight: row.item["unread"].flag ? .bold : .semibold)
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
    mark.symbolConfiguration = .init(pointSize: icon == "circle.fill" ? 7 : 12, weight: .medium)
    mark.contentTintColor =
      icon == "circle.fill" || check == true ? .controlAccentColor : .secondaryLabelColor
    needsLayout = true
  }
  override func layout() {
    super.layout()
    let w = max(66, bounds.width - 36)
    mark.frame = NSRect(x: 3, y: 53, width: 15, height: 15)
    sender.frame = NSRect(x: 21, y: 51, width: w - 64, height: 19)
    time.frame = NSRect(x: 21 + w - 62, y: 52, width: 62, height: 16)
    subject.frame = NSRect(x: 21, y: 30, width: w, height: 18)
    preview.frame = NSRect(x: 21, y: 10, width: w, height: 17)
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
    host.safeAreaRegions = []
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

  var body: some View {
    GeometryReader { geo in
      let narrow = geo.size.width < 720
      VStack(spacing: 10) {
        if store.folder == "History" || store.folder == "Focus" || store.boxes.isEmpty {
          VStack(spacing: 0) {
            toolbar.padding(.horizontal, 18).padding(.vertical, 12)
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
            } else {
              FocusMail(board: board, store: store)
            }
          }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).boardSurface()
        } else {
          HStack(spacing: 14) {
            if !narrow || !store.reading || store.selecting || store.active == nil {
              list(compact: narrow)
                .frame(width: narrow ? nil : min(398, max(308, geo.size.width * 0.335)))
                .boardSurface(white: 0.078)
            }
            if !narrow || (store.reading && !store.selecting && store.active != nil) {
              Group {
                if store.rows.isEmpty {
                  emptyState
                } else if store.selecting {
                  ContentUnavailableView(
                    "\(store.selection.count) selected", systemImage: "checkmark.circle",
                    description: Text("Click messages or Shift-click a range."))
                } else if let row = store.active {
                  ReaderPane(
                    row: row, store: store, board: board, compact: narrow, version: store.version)
                } else {
                  ContentUnavailableView("No message selected", systemImage: "envelope.open")
                }
              }.frame(maxWidth: .infinity, maxHeight: .infinity).boardSurface()
            }
          }
        }
        if !store.notice.isEmpty {
          HStack(spacing: 10) {
            Image(systemName: "checkmark.circle").foregroundStyle(.secondary)
            Text(store.notice)
            Spacer()
            Button("Undo") { Task { await store.undo() } }.disabled(store.saving)
              .buttonStyle(ToolButtonStyle(inset: 10, active: true))
            Button("Dismiss", systemImage: "xmark") { store.notice = "" }.labelStyle(.iconOnly)
              .buttonStyle(ToolButtonStyle())
          }.padding(.horizontal, 14).padding(.vertical, 6).boardSurface(white: 0.1)
        }
      }.padding(narrow ? 10 : 14)
    }
    .boardSheet(isPresented: $store.groupEditor) { InboxGroups(store: store) }
    .boardSheet(isPresented: $store.automation) { MailAutomation(store: store) }
    .boardSheet(isPresented: Binding(get: { store.draft != nil }, set: { if !$0 { store.draft = nil } }))
    {
      if let draft = store.draft { MailComposer(store: store, initial: draft) }
    }
    .task { await store.load() }
  }

  private var toolbar: some View {
    HStack(spacing: 6) {
      Menu {
        Picker("Folder", selection: $store.folder) {
          ForEach(
            ["Inbox", "All mail", "Archive", "Drafts", "Sent", "Done", "Focus"]
              + (board.overview["history"] != .null ? ["History"] : []), id: \.self
          ) { Text($0) }
        }.pickerStyle(.inline)
      } label: {
        HStack(spacing: 7) {
          Text(store.folder).font(.system(size: 21, weight: .semibold)).lineLimit(1)
          Image(systemName: "chevron.down").font(.system(size: 11, weight: .bold)).foregroundStyle(
            .secondary)
        }.contentShape(Rectangle())
      }.menuStyle(.button).menuIndicator(.hidden).buttonStyle(.plain)
        .help("Switch folder").accessibilityLabel("Folder, \(store.folder)")
      if !["History", "Focus"].contains(store.folder), !store.rows.isEmpty {
        Text("\(store.rows.count)").monospacedDigit().foregroundStyle(.secondary)
          .accessibilityLabel("\(store.rows.count) messages")
      }
      Spacer(minLength: 0)
      if store.loading || store.searching { ProgressView().controlSize(.small) }
      Menu {
        Button("Manage groups") { store.groupEditor = true }.disabled(store.boxes.isEmpty)
        Button("Inbox automation") { store.automation = true }.disabled(store.boxes.isEmpty)
        Button("Connect or edit inboxes") { board.settings(.services, service: "mail") }
        Divider()
        Button("Ask about mail") { board.ask("What needs me in my inboxes?") }
        Button("Chat access") { board.settings(.access) }
        Divider()
        Button("Refresh Mail") { Task { await store.load(fresh: true) } }
      } label: {
        Label("Mail options", systemImage: "ellipsis").labelStyle(.iconOnly)
      }.menuStyle(.button).menuIndicator(.hidden).buttonStyle(ToolButtonStyle())
        .help("Mail options")
      Button {
        store.compose()
      } label: {
        Image(systemName: "square.and.pencil").font(.system(size: 15, weight: .medium))
          .foregroundStyle(.black).frame(width: 32, height: 32)
          .background(.white.opacity(0.94), in: Circle()).contentShape(Circle())
      }.buttonStyle(.plain).keyboardShortcut("n").accessibilityLabel("Compose").help("Compose  ⌘N")
    }
  }

  private var inboxMenu: some View {
    let group = store.groups.first { $0.id == store.account }
    let box = store.boxes.first { $0.id == store.account }
    let name = group?["name"].text ?? box?["user"].text ?? "All inboxes"
    return Menu {
      Picker("Inboxes", selection: $store.account) {
        Text("All inboxes").tag("")
        ForEach(store.groups, id: \.id) { Text($0["name"].text).tag($0.id) }
        Divider()
        ForEach(store.boxes, id: \.id) {
          Text($0["user"].text + ($0["online"].flag ? "" : " · Offline")).tag($0.id)
        }
      }.pickerStyle(.inline)
    } label: {
      HStack(spacing: 5) {
        Text(name).lineLimit(1).truncationMode(.middle)
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
      }.foregroundStyle(.secondary).frame(minHeight: 20).contentShape(Rectangle())
    }.menuStyle(.button).menuIndicator(.hidden).buttonStyle(.plain)
      .help("Choose an inbox or group").accessibilityLabel("Inboxes, \(name)")
  }

  private var search: some View {
    BoardSearch(
      "Search mail", text: $store.query, focus: $store.searchFocus,
      onClear: {
        if store.provider { Task { await store.search(reset: true) } }
      }
    ) {
      Menu {
        Picker("Filter", selection: $store.filter) {
          ForEach(
            ["All", "Unread", "Attachments", "With draft"]
              + (store.folder == "Done" ? ["Waiting", "Completed"] : []), id: \.self
          ) { Text($0) }
        }.pickerStyle(.inline)
      } label: {
        Image(
          systemName: store.filter == "All"
            ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill"
        )
        .foregroundStyle(store.filter == "All" ? Color.secondary : Color.accentColor)
        .frame(width: 28, height: 28).contentShape(Rectangle())
      }.menuStyle(.button).menuIndicator(.hidden).buttonStyle(.plain)
        .accessibilityLabel("Filter messages, \(store.filter)").help(
          "Filter messages · \(store.filter)")
    }.onSubmit { Task { await store.search(reset: true) } }
  }

  private func list(compact: Bool) -> some View {
    VStack(spacing: 0) {
      VStack(alignment: .leading, spacing: 11) {
        VStack(alignment: .leading, spacing: 1) {
          toolbar
          inboxMenu
        }.padding(.horizontal, 3)
        search
        if !store.unavailable.isEmpty {
          Text("Unavailable · " + store.unavailable.joined(separator: ", "))
            .font(.caption).foregroundStyle(.orange).lineLimit(3)
        }
        if store.selecting {
          selectionBar
        } else if !["Drafts", "Sent"].contains(store.folder) || !store.term.isEmpty {
          HStack(spacing: 4) {
            if store.folder == "Inbox" && store.term.isEmpty {
              MailPriorities(bucket: $store.bucket)
            } else if !store.term.isEmpty {
              Text("Provider results for “\(store.term)”").foregroundStyle(.secondary).lineLimit(1)
            } else if store.filter != "All" {
              Text(store.filter).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            if !store.rows.isEmpty, !["Drafts", "Sent"].contains(store.folder) {
              Button("Select") {
                store.selecting = true
                store.anchor = nil
              }.buttonStyle(ToolButtonStyle(inset: 8))
            }
          }.font(.system(size: 12.5, weight: .medium)).frame(height: 30)
        }
      }.padding(.horizontal, 15).padding(.top, 14).padding(.bottom, 10)
      Divider().padding(.horizontal, 15)
      if store.rows.isEmpty {
        if compact {
          emptyState
        } else {
          Spacer(minLength: 0)
        }
      } else {
        MailTableView(
          store: store, version: store.version, chosen: store.chosen, selecting: store.selecting,
          selection: store.selection
        )
        .padding(.vertical, 7)
      }
      if store.hasMore && store.folder != "Drafts"
        && (store.query.boardTrim.isEmpty || !store.term.isEmpty)
      {
        Button("Load older mail") { Task { await store.search(reset: false) } }.disabled(
          store.searching
        ).buttonStyle(ToolButtonStyle(inset: 10)).padding(.bottom, 7)
      }
    }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
  }

  @ViewBuilder private var emptyState: some View {
    Group {
      if store.loading || store.searching {
        ProgressView(store.searching ? "Searching…" : "Loading mail…")
      } else if !store.query.boardTrim.isEmpty {
        if store.term.isEmpty && store.folder != "Drafts" {
          empty("No local matches", "magnifyingglass", "Search provider") {
            Task { await store.search(reset: true) }
          }
        } else {
          empty("No results", "magnifyingglass", "Clear search") {
            store.query = ""
            if store.provider { Task { await store.search(reset: true) } }
          }
        }
      } else if store.filter != "All" {
        empty("No matching messages", "line.3.horizontal.decrease", "Clear filter") {
          store.filter = "All"
        }
      } else if !store.unavailable.isEmpty {
        empty("Some mail is unavailable", "wifi.exclamationmark", "Try again") {
          Task { await store.load(fresh: true) }
        }
      } else if store.folder == "Inbox" && store.bucket != "all" {
        empty(
          store.bucket == "needs" ? "Nothing needs your attention" : "No FYI messages",
          "checkmark.circle", "Show all in Inbox"
        ) { store.bucket = "all" }
      } else if store.folder == "Drafts" || store.folder == "Inbox" {
        empty(store.folder == "Drafts" ? "No drafts" : "Inbox is empty", "tray", "New message") {
          store.compose()
        }
      } else {
        empty("No messages in " + store.folder, "tray", "Back to Inbox") {
          store.folder = "Inbox"
        }
      }
    }.frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func empty(
    _ title: String, _ symbol: String, _ action: String, perform: @escaping () -> Void
  ) -> some View {
    VStack(spacing: 12) {
      Image(systemName: symbol).font(.system(size: 32, weight: .light))
        .foregroundStyle(.secondary).accessibilityHidden(true)
      Text(title).font(.system(size: 17, weight: .medium)).multilineTextAlignment(.center)
      Button(action, action: perform).boardAction()
    }.padding(20)
  }

  private var selectionBar: some View {
    let marked = store.rows.filter { store.selection.contains($0.id) && !$0.outgoing }
    return HStack(spacing: 2) {
      Button("All") { store.selection = Set(store.rows.filter { !$0.outgoing }.map(\.id)) }
      Text("\(store.selection.count)").monospacedDigit().foregroundStyle(.secondary)
        .accessibilityLabel("\(store.selection.count) selected")
      Spacer(minLength: 1)
      if marked.contains(where: { $0.item["state"] == "open" }) {
        Button("Done") {
          let items = marked.filter { $0.item["state"] == "open" }
          Task { await store.change(items, to: "done") }
        }.background(.white.opacity(0.1), in: Capsule())
      }
      if marked.contains(where: { $0.item["state"] != "open" }) {
        Button("Reopen") {
          let items = marked.filter { $0.item["state"] != "open" }
          Task { await store.change(items, to: "open") }
        }.background(.white.opacity(0.1), in: Capsule())
      }
      Button("Cancel") { store.endSelection() }.keyboardShortcut(.cancelAction)
    }.font(.system(size: 12.5, weight: .medium)).buttonStyle(
      ToolButtonStyle(inset: 8, active: true)
    )
    .disabled(store.saving).frame(height: 30)
  }
}

struct MailPriorities: View {
  @Binding var bucket: String
  var includeHandled = false

  var body: some View {
    HStack(spacing: 1) {
      tab("Needs you", "needs")
      tab("FYI", "fyi")
      if includeHandled { tab("Handled", "handled") } else { tab("All", "all") }
    }.slidingSelection(bucket).accessibilityElement(children: .contain).accessibilityLabel(
      "Priority")
  }

  private func tab(_ title: String, _ id: String) -> some View {
    Button(title) { bucket = id }.lineLimit(1)
      .buttonStyle(ToolButtonStyle(inset: 10, active: bucket == id))
      .selectionTab(id, active: bucket == id)
  }
}
