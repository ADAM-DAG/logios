import Foundation
import Observation
import SwiftUI

struct MailEntry: Identifiable, Sendable {
  let item: Payload
  let id: String
  let sender: String
  let subject: String
  let preview: String
  let date: Double
  let stamp: String
  let outgoing: Bool
  init(_ row: Payload) {
    item = row
    id = row.id
    outgoing = row["base"] != .null || row["kind"] != .null || row["sent"].flag
    sender = row["from"].text.or(row["to"].text).or(row["address"].text).or("No recipient")
    subject = row["subject"].text.or("(No subject)")
    preview = String(row["summary"].text.or(row["body"].text).or(row["text"].text).prefix(180))
      .split(whereSeparator: \.isWhitespace).joined(separator: " ")
    date = max(row["receivedAt"].value, row["at"].value)
    let time = Date(timeIntervalSince1970: date / 1000)
    stamp =
      date == 0
      ? ""
      : Calendar.current.isDateInToday(time)
        ? time.formatted(date: .omitted, time: .shortened)
        : time.formatted(.dateTime.month(.abbreviated).day())
  }
  var path: String {
    var components = URLComponents()
    components.queryItems = [
      URLQueryItem(name: "uid", value: String(item["uid"].int)),
      URLQueryItem(name: "validity", value: String(item["validity"].int)),
      URLQueryItem(name: "gmailId", value: item["gmailId"].text),
      URLQueryItem(name: "folder", value: item["sent"].flag ? "sent" : "inbox"),
      URLQueryItem(name: "nameSpace", value: item["folder"].text),
    ]
    return "mail/content/\(item["account"].text.segment)/\(id.segment)?"
      + (components.percentEncodedQuery ?? "")
  }
  func attachment(_ file: Payload, at index: Int) -> String {
    if !file["hash"].text.isEmpty { return "mail/files/\(id.segment)/\(index)" }
    let encoded =
      file["name"].text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
    return path + "&file=\(index)&name=" + encoded
  }
  func reply(all: Bool) -> Payload {
    let recipients = item["reply"].text.or(item["address"].text)
    func addresses(_ input: String) -> [String] {
      input.components(separatedBy: CharacterSet(charactersIn: ",;\n")).map(\.boardTrim).filter {
        !$0.isEmpty
      }
    }
    var seen = Set(
      addresses(recipients).map { $0.lowercased() } + [item["mailbox"].text.lowercased()])
    let others = (addresses(item["to"].text) + addresses(item["cc"].text)).filter {
      seen.insert($0.lowercased()).inserted
    }
    return [
      "replyTo": .string(id), "messageId": item["messageId"], "account": item["account"],
      "kind": "reply", "to": .string(recipients),
      "cc": .string(all ? others.joined(separator: ", ") : ""),
      "subject": .string(subject.lowercased().hasPrefix("re:") ? subject : "Re: " + subject),
    ]
  }
}

private struct MailQuery: Sendable {
  let folder, account, bucket, filter, needle: String
  let workspace: Payload
  let extra: [Payload]
  let remoteSearch: Bool
  func apply() async -> [MailEntry] {
    let part = workspace["groups"].list.first { $0.id == account }
    let members = Set(part?["accounts"].list.map(\.text) ?? [account])
    let drafts = workspace["drafts"].list
    let ids = Set(drafts.map(\.id))
    var items = workspace["rows"].list
    if folder == "Drafts" { items = drafts }
    if folder == "Sent" { items = workspace["sent"].list }
    if folder == "Archive" || folder == "All mail" || remoteSearch { items = [] }
    var seen = Set<String>()
    var result = [MailEntry]()
    for row in items + extra {
      if Task.isCancelled { return [] }
      guard !row.id.isEmpty, seen.insert(row.id).inserted,
        account.isEmpty || members.contains(row["account"].text)
      else { continue }
      if !remoteSearch {
        if folder == "Inbox"
          && (row["state"] != "open" || (bucket != "all" && row["bucket"].text != bucket))
        {
          continue
        }
        if folder == "Done" && row["state"] == "open" { continue }
        if !needle.isEmpty
          && !["from", "to", "address", "subject", "body", "text", "mailbox", "cc"].contains(
            where: { row[$0].text.localizedCaseInsensitiveContains(needle) })
        {
          continue
        }
      }
      switch filter {
      case "Waiting" where row["state"] != "waiting": continue
      case "Completed" where row["state"] != "done": continue
      case "Unread" where !row["unread"].flag: continue
      case "Attachments" where row["files"].list.isEmpty: continue
      case "With draft" where !ids.contains(row.id): continue
      default: result.append(MailEntry(row))
      }
    }
    return result.sorted { $0.date > $1.date }
  }
}

@Observable @MainActor
final class MailStore {
  let api: DashboardAPI
  weak var board: NativeBoard?
  var workspace: Payload = .null
  var folder = "Inbox" { didSet { if oldValue != folder { reset() } } }
  var account = "" { didSet { if account != oldValue { reset() } } }
  var filter = "All" { didSet { refilter() } }
  var bucket = "needs" { didSet { refilter() } }
  var query = "" {
    didSet {
      if query != oldValue {
        clearPage()
        refilter()
      }
    }
  }
  var rows = [MailEntry]()
  var version = 0
  var chosen = ""
  var reading = false
  var selecting = false
  var selection = Set<String>()
  var anchor: String?
  var loading = false
  var saving = false
  var searching = false
  var gaps = [String]()
  var previous: [String: [String]] = [:]
  var notice = ""
  var draft: Payload?
  var groupEditor = false
  var automation = false
  var searchFocus = false
  var historyEdits = [String: String]()
  var boxes: [Payload] { workspace["boxes"].list }
  var groups: [Payload] { workspace["groups"].list }
  var active: MailEntry? { rows.first(where: { $0.id == chosen }) ?? rows.first }
  var provider: Bool { ["All mail", "Archive", "Sent"].contains(folder) }
  var hasMore: Bool {
    cursors != .null ? !cursors.fields.isEmpty : provider || !initial.fields.isEmpty
  }
  var term = ""
  private var extra = [Payload]()
  private var cursors: Payload = .null
  private var loadNumber = 0
  @ObservationIgnored private var currentLoad: Task<Void, Never>?
  private var searchNumber = 0
  private var revision = 0
  @ObservationIgnored private var filtering: Task<Void, Never>?
  @ObservationIgnored weak var reader: NSHostingView<ReaderContent>?
  @ObservationIgnored weak var table: InboxTable?
  init(api: DashboardAPI) { self.api = api }

  var unavailable: [String] {
    gaps + scopedBoxes.filter { !$0["online"].flag }.map { $0["user"].text }
  }
  private var scopedBoxes: [Payload] {
    if account.isEmpty { return boxes }
    let group = groups.first { $0.id == account }
    return boxes.filter {
      $0.id == account || group?["accounts"].list.contains(.string($0.id)) == true
    }
  }
  private var initial: Payload {
    var result = [String: Payload]()
    for box in scopedBoxes where box["cursor"] != .null { result[box.id] = box["cursor"] }
    return .object(result)
  }
  func load(fresh: Bool = false) async {
    if let currentLoad, !fresh {
      await currentLoad.value
      return
    }
    currentLoad?.cancel()
    loadNumber += 1
    let n = loadNumber
    let job = Task { await receive(fresh: fresh, n: n) }
    currentLoad = job
    await job.value
    if n == loadNumber { currentLoad = nil }
  }
  private func receive(fresh: Bool, n: Int) async {
    guard !Task.isCancelled else { return }
    let before = revision
    loading = true
    defer { if loadNumber == n { loading = false } }
    do {
      let result = try await api.call(fresh ? "mail/workspace?fresh=1" : "mail/workspace")
      guard loadNumber == n, before == revision else { return }
      workspace = result
      if !account.isEmpty && scopedBoxes.isEmpty { account = "" }
      if provider && (fresh || cursors == .null) { await search(reset: true) }
      await rebuild()
    } catch { board?.report(error) }
  }
  func reset() {
    clearPage()
    chosen = ""
    reading = false
    rows = []
    version += 1
    filter = "All"
    query = ""
    if provider && !boxes.isEmpty { Task { await search(reset: true) } }
  }
  func clearPage() {
    searchNumber += 1
    searching = false
    term = ""
    extra = []
    gaps = []
    cursors = .null
  }
  func refilter() {
    endSelection()
    filtering?.cancel()
    filtering = Task {
      if !query.isEmpty { try? await Task.sleep(for: .milliseconds(110)) }
      if !Task.isCancelled { await rebuild() }
    }
  }
  private var generation = 0
  func rebuild() async {
    generation += 1
    let n = generation
    let result = await MailQuery(
      folder: folder, account: account, bucket: bucket, filter: filter, needle: query.boardTrim,
      workspace: workspace, extra: extra, remoteSearch: !term.isEmpty
    ).apply()
    guard n == generation, !Task.isCancelled else { return }
    rows = result
    selection.formIntersection(result.map(\.id))
    if !rows.contains(where: { $0.id == chosen }) { chosen = rows.first?.id ?? "" }
    version += 1
  }
  func search(reset: Bool) async {
    guard !boxes.isEmpty, !searching, !["Drafts", "History", "Focus"].contains(folder) else {
      return
    }
    searching = true
    searchNumber += 1
    let n = searchNumber
    let before = revision
    defer { if searchNumber == n { searching = false } }
    let text = reset ? query.boardTrim : term
    let scope =
      folder == "Sent"
      ? "sent"
      : folder == "Archive" ? "archive" : (folder == "All mail" || !text.isEmpty) ? "all" : "inbox"
    var cursor = cursors
    if reset || cursor == .null {
      var selected = [String: Payload]()
      for box in scopedBoxes { selected[box.id] = .null }
      cursor = scope == "inbox" && !reset ? initial : .object(selected)
    }
    do {
      let page = try await api.call(
        "mail/search", "POST", ["folder": .string(scope), "term": .string(text), "cursors": cursor])
      guard searchNumber == n, before == revision else { return }
      if reset {
        extra.removeAll()
        chosen = ""
        endSelection()
      }
      term = text
      cursors = page["cursors"]
      gaps = page["gaps"].list.map(\.text)
      extra += page["rows"].list
      await rebuild()
    } catch { board?.report(error) }
  }
  func showFolder(_ name: String, bucket: String = "needs", filter: String = "All") {
    folder = name
    account = ""
    reset()
    self.bucket = bucket
    self.filter = filter
    board?.go(.mail)
  }
  func open(_ id: String) {
    board?.go(.mail)
    folder =
      workspace["rows"].list.contains { $0.id == id && $0["state"] != "open" } ? "Done" : "Inbox"
    bucket = "all"
    account = ""
    filter = "All"
    query = ""
    Task {
      if workspace == .null { await load() }
      filtering?.cancel()
      await rebuild()
      if rows.contains(where: { $0.id == id }) {
        chosen = id
        reading = true
      } else {
        board?.error = "This message is outside the loaded inbox. Search All mail."
      }
    }
  }
  func select(_ index: Int, range: Bool = false, toggle: Bool = false) {
    guard rows.indices.contains(index) else { return }
    let id = rows[index].id
    if (selecting || range || toggle) && folder != "Sent" && folder != "Drafts" {
      if !selecting, !chosen.isEmpty {
        selection.insert(chosen)
        anchor = chosen
      }
      selecting = true
      if range, let start = rows.firstIndex(where: { $0.id == anchor }) {
        selection.formUnion(rows[min(index, start)...max(index, start)].map(\.id))
      } else {
        if !selection.insert(id).inserted { selection.remove(id) }
        anchor = id
      }
    } else {
      reading = true
      anchor = id
    }
    chosen = id
    if !selecting, let reader, !reader.rootView.compact, let board, reader.rootView.row.id != id {
      table?.sync(version, id: id, selecting: false, selected: [])
      reader.rootView = ReaderContent(
        row: rows[index], store: self, board: board, compact: false, version: version)
      reader.needsLayout = true
      reader.layoutSubtreeIfNeeded()
    }
  }
  func endSelection() {
    selecting = false
    selection.removeAll()
    anchor = nil
  }
  func compose(_ item: Payload = [:]) {
    Task {
      if workspace == .null { await load() }
      guard !Task.isCancelled, workspace != .null else { return }
      guard !boxes.isEmpty else {
        board?.settings(.services, service: "mail")
        return
      }
      let box = scopedBoxes.first(where: { $0["sending"].flag }) ?? scopedBoxes.first ?? boxes[0]
      draft = item["account"] == .null ? item.with(["account": .string(box.id)]) : item
    }
  }
  private func write(_ ids: [String], state: String) async throws {
    try await api.call("mail/status", "POST", ["ids": .strings(ids), "status": .string(state)])
    revision += 1
    let changed = Set(ids)
    func patch(_ row: Payload) -> Payload {
      changed.contains(row.id) ? row.with(["state": .string(state)]) : row
    }
    workspace["rows"] = .array(workspace["rows"].list.map(patch))
    extra = extra.map(patch)
    await rebuild()
  }
  func change(_ messages: [MailEntry], to state: String) async {
    guard !saving, !messages.isEmpty else { return }
    saving = true
    defer { saving = false }
    let ids = messages.map(\.id)
    let before = Dictionary(grouping: messages, by: { $0.item["state"].text.or("open") }).mapValues
    { $0.map(\.id) }
    let index = rows.firstIndex { $0.id == chosen } ?? 0
    let advance = ids.contains(chosen)
    do {
      try await write(ids, state: state)
      previous = before
      if !rows.isEmpty && advance && !provider { chosen = rows[min(rows.count - 1, index)].id }
      endSelection()
      notice = "\(messages.count) " + (state == "done" ? "marked done" : "reopened")
      Task { await board?.refresh() }
    } catch { board?.report(error) }
  }
  func undo() async {
    guard !saving else { return }
    saving = true
    defer { saving = false }
    do {
      for (state, ids) in previous {
        try await write(ids, state: state)
        previous[state] = nil
      }
      notice = ""
      Task { await board?.refresh() }
    } catch { board?.report(error) }
  }
  func label(_ row: MailEntry) {
    let label: Payload = row.item["bucket"] == "needs" ? "fyi" : "needs"
    board?.execute {
      try await self.api.call("mail/label", "POST", ["id": .string(row.id), "label": label])
      self.revision += 1
      self.extra = self.extra.map { $0.id == row.id ? $0.with(["bucket": label]) : $0 }
      await self.load(fresh: true)
    }
  }

  func saveGroups(_ groups: [Payload]) async throws {
    let result = try await api.call(
      "mail/groups", "POST", ["previous": workspace["groups"], "groups": .array(groups)])
    revision += 1
    workspace["groups"] = result["groups"]
    account = ""
    reset()
  }
}
