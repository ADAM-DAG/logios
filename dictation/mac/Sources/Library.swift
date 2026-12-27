import AppKit
import SwiftUI

struct DictationResult: Identifiable {
  let id = UUID()
  let raw: String
  let text: String
  let style: WritingStyle
  let source: String
  var edited: String? = nil
  var input: String = ""
  var duration: Double = 0
  var language: String = ""
  var engine: EditingEngine = .rules
  var reviewStatus = Punctuation.Status.skipped.rawValue
  let date = Date()
}

@MainActor final class Library: ObservableObject {
  @Published private(set) var vocabulary: Vocabulary
  @Published private(set) var recent = [DictationResult]()
  @Published var warning: String?
  private var window: NSWindow?
  private let file: URL
  private let defaults: UserDefaults
  @Published var remember: Bool {
    didSet {
      defaults.set(remember, forKey: "rememberRecent")
      if !remember { recent = Array(recent.prefix(1)) }
    }
  }
  init(file: URL = Vocabulary.file, defaults: UserDefaults = .standard) {
    self.file = file
    self.defaults = defaults
    remember = defaults.bool(forKey: "rememberRecent")
    do { vocabulary = try Vocabulary.read(from: file) } catch {
      vocabulary = try! Vocabulary()
      warning =
        "Could not read the dictionary. Your file was left untouched. \(error.localizedDescription)"
    }
  }
  func record(_ item: DictationResult) {
    recent = [item] + recent.prefix(remember ? 9 : 0)
  }
  func clear() { recent.removeAll() }
  func update(_ entry: Entry, remove: Bool = false) throws {
    // Don't overwrite an unreadable or externally modified file.
    let disk = try Vocabulary.read(from: file)
    guard disk.entries == vocabulary.entries else {
      vocabulary = disk
      throw CocoaError(.fileWriteFileExists)
    }
    var next = disk.entries.filter { $0.id != entry.id }
    if !remove { next.append(entry) }
    let edited = try Vocabulary(next)
    try edited.save(to: file)
    vocabulary = edited
    warning = nil
  }
  func show() {
    if window == nil {
      let w = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 580, height: 545),
        styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered,
        defer: false)
      #if LOGIOS_UNIFIED
      w.title = "Dictionary & Snippets"
      w.appearance = NSAppearance(named: .darkAqua)
      #else
      w.title = "Logios Dictation"
      #endif
      w.contentView = NSHostingView(rootView: LibraryView(library: self))
      w.isReleasedWhenClosed = false
      w.isRestorable = false
      w.center()
      window = w
    }
    if window?.isMiniaturized == true { window?.deminiaturize(nil) }
    NSApp.activate(ignoringOtherApps: true)
    window?.makeKeyAndOrderFront(nil)
  }
}

struct Draft: Identifiable {
  var entry: Entry
  var snippet: Bool
  var exists: Bool
  var reference: String? = nil
  var id: UUID { entry.id }
}

struct LibraryView: View {
  @ObservedObject var library: Library
  enum Section: String, CaseIterable {
    case words = "Dictionary"
    case snippets = "Snippets"
    case recent = "Recent"
  }
  @State var section = Section.words
  @State var query = ""
  @State var draft: Draft?
  @State var copied: UUID?
  @State private var review: PolishRequest?
  private var entries: [Entry] {
    library.vocabulary.entries.filter { entry in
      entry.isSnippet == (section == .snippets)
        && (query.isEmpty
          || (entry.phrases + [entry.snippet]).contains {
            $0.localizedCaseInsensitiveContains(query)
          })
    }.sorted { $0.spelling.localizedStandardCompare($1.spelling) == .orderedAscending }
  }
  var body: some View {
    VStack(spacing: 16) {
      Picker("Library", selection: $section) {
        ForEach(Section.allCases, id: \.self) { Text($0.rawValue).tag($0) }
      }.labelsHidden().pickerStyle(.segmented).frame(width: 330)
        .onChange(of: section) { query = "" }
      if let warning = library.warning {
        Text(warning).foregroundStyle(.red).textSelection(.enabled)
      }
      if section == .recent { recent } else { dictionary }
    }.onChange(of: library.vocabulary.entries) { copied = nil }
      .padding(20).frame(minWidth: 520, minHeight: 400).background(
        Color(nsColor: .windowBackgroundColor)
      )
      .sheet(item: $review) { request in
        PolishReview(source: request.text, engine: request.engine, vocabulary: library.vocabulary)
      }
      .sheet(item: $draft) { item in EntryEditor(library: library, draft: item) }
  }
  @ViewBuilder var dictionary: some View {
    let snippet = section == .snippets
    HStack {
      HStack(spacing: 6) {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
        TextField(snippet ? "Search snippets" : "Search words and aliases", text: $query)
          .textFieldStyle(.plain)
        if !query.isEmpty {
          Button {
            query = ""
          } label: {
            Image(systemName: "xmark.circle.fill")
          }.buttonStyle(.plain).foregroundStyle(.secondary)
        }
      }.padding(7).background(.quaternary.opacity(0.6), in: RoundedRectangle(cornerRadius: 8))
      Button {
        draft = Draft(entry: Entry(spelling: query), snippet: snippet, exists: false)
      } label: {
        Label(snippet ? "Add Snippet" : "Add Word", systemImage: "plus")
      }
      .buttonStyle(.borderedProminent).keyboardShortcut("n")
    }
    let list = entries
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 0) {
        ForEach(list) { entry in
          Button {
            draft = Draft(entry: entry, snippet: snippet, exists: true)
          } label: {
            HStack(spacing: 12) {
              Image(systemName: snippet ? "text.quote" : "character.book.closed").font(.title3)
                .foregroundStyle(Color.accentColor).frame(width: 24)
              VStack(alignment: .leading, spacing: 4) {
                Text(entry.spelling).font(.headline).lineLimit(1)
                let detail = snippet ? entry.snippet : entry.aliases.joined(separator: ", ")
                Text(detail.isEmpty ? "Preferred spelling" : detail).foregroundStyle(.secondary)
                  .lineLimit(2)
              }
              Spacer()
              Image(systemName: "chevron.right").foregroundStyle(.tertiary)
            }.padding(.horizontal, 14).padding(.vertical, 12).contentShape(Rectangle())
          }.buttonStyle(.plain)
          if entry.id != list.last?.id { Divider().padding(.leading, 50) }
        }
      }
    }.background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
      .overlay {
        if list.isEmpty {
          ContentUnavailableView(
            query.isEmpty
              ? (snippet ? "Add a spoken shortcut" : "Teach Logios a name") : "No results",
            systemImage: snippet ? "text.quote" : "book.closed",
            description: Text(
              query.isEmpty
                ? (snippet
                  ? "Turn a short phrase into a longer message."
                  : "Add the correct spelling and what you hear instead.") : "Try another spelling."
            ))
        }
      }
    HStack {
      Label(
        snippet
          ? "Say the shortcut on its own to insert the full text."
          : "Saved on this Mac. Verbatim skips corrections.", systemImage: snippet ? "mic" : "lock")
      Spacer()
    }.font(.callout).foregroundStyle(.secondary)
  }
  @ViewBuilder var recent: some View {
    HStack {
      Toggle("Keep the last 10 until quit", isOn: $library.remember)
      Spacer()
      Button("Clear") { library.clear() }.disabled(library.recent.isEmpty)
    }
    ScrollView {
      LazyVStack(spacing: 12) {
        ForEach(library.recent) { item in
          let preview = library.vocabulary.apply(item.edited ?? item.raw, style: item.style)
          VStack(alignment: .leading, spacing: 10) {
            HStack {
              Text(item.date, style: .time)
              Text("·  " + item.source + "  ·  " + item.style.rawValue)
              if item.edited != nil {
                Label("Context", systemImage: "text.badge.checkmark").font(.caption)
              }
              Spacer()
              Button(copied == item.id ? "Copied" : "Copy") {
                Insertion.copy(preview)
                copied = item.id
              }
            }.foregroundStyle(.secondary)
            if !item.input.isEmpty {
              Text(
                item.input + " · " + String(format: "%.1f s", item.duration) + " · "
                  + (item.language.isEmpty ? "Auto" : item.language.uppercased())
              )
              .font(.caption).foregroundStyle(.secondary)
            }
            if item.language == "en" && item.engine.isServer {
              Text(item.reviewStatus).font(.caption).foregroundStyle(.secondary)
            }
            Text(preview).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
            if item.raw != preview {
              DisclosureGroup("Original") {
                Text(item.raw).textSelection(.enabled).frame(
                  maxWidth: .infinity, alignment: .leading)
              }
            }
            HStack(spacing: 16) {
              Button("Teach a Spelling…") {
                draft = Draft(entry: Entry(), snippet: false, exists: false, reference: item.raw)
              }.buttonStyle(.link)
              if item.language == "en", let location = item.engine.location {
                Button("Polish on \(location)…") {
                  // Only the original server transcript can go back to that host.
                  // Never upload snippets, dictionary expansions or nearby names.
                  let text: String
                  if case .server = item.engine { text = item.raw } else { text = preview }
                  review = PolishRequest(text: text, engine: item.engine)
                }.buttonStyle(.link)
              }
            }
          }.padding(14).background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 12))
        }
      }
    }.overlay {
      if library.recent.isEmpty {
        ContentUnavailableView("No recent dictation", systemImage: "waveform")
      }
    }
    Text("Recent clears on quit. Test Samples has its own setting in the menu.")
      .foregroundStyle(.secondary).font(.callout)
  }
}

struct EntryEditor: View {
  @ObservedObject var library: Library
  let draft: Draft
  @State private var spelling: String
  @State private var aliases: String
  @State private var expansion: String
  @State private var error = ""
  @State private var confirm = false
  @Environment(\.dismiss) private var dismiss
  @FocusState private var focus: Bool
  init(library: Library, draft: Draft) {
    self.library = library
    self.draft = draft
    _spelling = State(initialValue: draft.entry.spelling)
    _aliases = State(initialValue: draft.entry.aliases.joined(separator: ", "))
    _expansion = State(initialValue: draft.entry.snippet)
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text((draft.exists ? "Edit " : "Add ") + (draft.snippet ? "Snippet" : "Word")).font(
        .title2.bold())
      if let original = draft.reference {
        Text("Select the words Logios misheard").font(.headline)
        PhraseSelection(text: original, alias: $aliases).frame(height: 78).background(
          Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 6))
      }
      VStack(alignment: .leading) {
        Text(draft.snippet ? "Spoken shortcut" : "Preferred spelling").font(.headline)
        TextField(draft.snippet ? "My sign off" : "ASUS TUF", text: $spelling).focused($focus)
          .autocorrectionDisabled()
      }
      if draft.snippet {
        Text("Insert this text").font(.headline)
        TextEditor(text: $expansion).font(.body).frame(height: 120).border(.quaternary)
      } else {
        VStack(alignment: .leading) {
          Text("Also heard as").font(.headline)
          TextField("Asus stuff, Asus tough", text: $aliases, axis: .vertical).lineLimit(1...4)
            .autocorrectionDisabled()
          Text("Optional. Separate variations with commas.").font(.callout).foregroundStyle(
            .secondary)
        }
      }
      if !error.isEmpty { Text(error).foregroundStyle(.red) }
      HStack {
        if draft.exists { Button("Delete…", role: .destructive) { confirm = true } }
        Spacer()
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Button("Save") { save() }.keyboardShortcut(.defaultAction)
          .disabled(spelling.trimmed.isEmpty || (draft.snippet && expansion.trimmed.isEmpty))
      }
    }.padding(22).frame(width: 430).background(Color(nsColor: .windowBackgroundColor)).onAppear {
      focus = true
    }
    .confirmationDialog("Delete this entry?", isPresented: $confirm) {
      Button("Delete", role: .destructive) { save(remove: true) }
    }
  }
  private func save(remove: Bool = false) {
    do {
      var entry = draft.entry
      if !remove {
        entry.spelling = spelling.trimmed
        entry.aliases = aliases.components(separatedBy: ",").map(\.trimmed).filter { !$0.isEmpty }
        entry.snippet = draft.snippet ? expansion : ""
        if !draft.exists && !draft.snippet,
          let existing = library.vocabulary.entries.first(where: {
            !$0.isSnippet && Vocabulary.key($0.spelling) == Vocabulary.key(entry.spelling)
          })
        {
          entry.id = existing.id
          entry.aliases = existing.aliases + entry.aliases.filter { !existing.aliases.contains($0) }
        }
      }
      try library.update(entry, remove: remove)
      dismiss()
    } catch { self.error = error.localizedDescription }
  }
}
extension String {
  fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

// The selection comes from the displayed transcript only, never from other apps.
private struct PhraseSelection: NSViewRepresentable {
  let text: String
  @Binding var alias: String
  final class Observer: NSObject, NSTextViewDelegate {
    let alias: Binding<String>
    init(_ alias: Binding<String>) { self.alias = alias }
    func textViewDidChangeSelection(_ notification: Notification) {
      guard let view = notification.object as? NSTextView, view.selectedRange().length > 0 else {
        return
      }
      let value = (view.string as NSString).substring(with: view.selectedRange())
        .trimmingCharacters(in: .punctuationCharacters.union(.whitespacesAndNewlines))
      guard !value.isEmpty, value.count <= 160 else { return }
      alias.wrappedValue = value
    }
  }
  func makeCoordinator() -> Observer { Observer($alias) }
  func makeNSView(context: Context) -> NSScrollView {
    let scroll = NSTextView.scrollableTextView()
    let view = scroll.documentView as! NSTextView
    view.isEditable = false
    view.string = text
    view.font = .systemFont(ofSize: 13)
    view.textContainerInset = NSSize(width: 4, height: 6)
    view.delegate = context.coordinator
    return scroll
  }
  func updateNSView(_ view: NSScrollView, context: Context) {}
}

private struct PolishRequest: Identifiable {
  let id = UUID()
  let text: String
  let engine: EditingEngine
}

struct PolishReview: View {
  let source: String
  let engine: EditingEngine
  var vocabulary: Vocabulary? = nil
  @State private var result = ""
  @State private var loading = true
  @State private var failed = false
  @Environment(\.dismiss) private var dismiss
  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text("Polish on \(engine.location ?? "")").font(.title2.bold())
      Text(engine.isServer ? "Original transcript" : "Current transcript").font(.headline)
      ScrollView {
        Text(source).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
      }
      .frame(height: 100)
      Divider()
      Text(!loading && result == source ? "No changes suggested" : "Edited draft").font(.headline)
      Group {
        if loading {
          ProgressView(engine.isServer ? "Editing on your server…" : "Editing on this Mac…")
            .controlSize(.small)
        } else if failed {
          Text(
            source.count > 4200
              ? "This transcript is too long to polish."
              : "Editing is unavailable. The original is unchanged."
          ).foregroundStyle(.secondary)
        } else {
          TextEditor(text: $result).font(.body).scrollContentBackground(.hidden).padding(8)
            .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 8))
        }
      }.frame(maxWidth: .infinity).frame(height: 175)
      HStack {
        Text("Check names, numbers and meaning before copying.").font(.callout).foregroundStyle(
          .secondary)
        Spacer()
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Button("Copy Draft") {
          Insertion.copy(result)
          dismiss()
        }
        .disabled(
          loading || failed || result.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        )
        .buttonStyle(.borderedProminent)
      }
    }.padding(22).frame(width: 580)
      .background(Color(nsColor: .windowBackgroundColor))
      .task {
        let draft = await Corrections.polish(source, engine: engine)
        guard !Task.isCancelled else { return }
        if let draft, engine.isServer {
          let formatted = EnglishContext().layout(
            draft.replacingOccurrences(
              of: #"[ \t]+\n"#, with: "\n", options: .regularExpression))
          result = vocabulary?.applySpellings(formatted) ?? formatted
        } else {
          result = draft ?? ""
        }
        failed = result.isEmpty
        loading = false
      }
  }
}
