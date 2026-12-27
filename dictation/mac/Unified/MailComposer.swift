import SwiftUI
import UniformTypeIdentifiers

// Translate the dashboard's bounded document schema directly to TextKit.
// Rust derives the plain-text review (including link destinations) and MIME.
@MainActor
enum DraftDocument {
  static let block = NSAttributedString.Key("LogiosParagraph")
  static let base: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 14), .foregroundColor: NSColor.labelColor,
  ]

  static func decode(_ draft: Payload) -> NSAttributedString {
    guard draft["doc"]["type"] == "doc" else {
      return NSAttributedString(string: draft["text"].text, attributes: base)
    }
    let output = NSMutableAttributedString()
    var paragraphs = 0
    func append(_ item: Payload, style: String = "", depth: Int = 0) {
      guard depth < 20 else { return }
      var format = style
      switch item["type"].text {
      case "heading": format = "heading\(item["attrs"]["level"].int)"
      case "bulletList", "orderedList", "blockquote": format = item["type"].text
      default: break
      }
      if item["type"] == "paragraph" || item["type"] == "heading" {
        if paragraphs > 0 { output.append(NSAttributedString(string: "\n", attributes: base)) }
        paragraphs += 1
      }
      if item["type"] == "text" || item["type"] == "hardBreak" {
        var attrs = base
        var traits = NSFontTraitMask()
        if format.hasPrefix("heading") { traits.insert(.boldFontMask) }
        if !format.isEmpty { attrs[block] = format }
        for mark in item["marks"].list {
          switch mark["type"].text {
          case "bold": traits.insert(.boldFontMask)
          case "italic": traits.insert(.italicFontMask)
          case "code": traits.insert(.fixedPitchFontMask)
          case "underline": attrs[.underlineStyle] = 1
          case "strike": attrs[.strikethroughStyle] = 1
          case "link": attrs[.link] = mark["attrs"]["href"].text
          default: break
          }
        }
        let font = NSFont.systemFont(ofSize: format.hasPrefix("heading") ? 18 : 14)
        attrs[.font] = NSFontManager.shared.convert(font, toHaveTrait: traits)
        if ["orderedList", "bulletList", "blockquote"].contains(format) {
          let p = NSMutableParagraphStyle()
          p.headIndent = 22
          p.firstLineHeadIndent = 22
          attrs[.paragraphStyle] = p
        }
        output.append(
          NSAttributedString(
            string: item["type"] == "hardBreak" ? "\u{2028}" : item["text"].text, attributes: attrs)
        )
      }
      for child in item["content"].list { append(child, style: format, depth: depth + 1) }
    }
    append(draft["doc"])
    return output
  }

  static func encode(_ text: NSAttributedString) -> Payload {
    var content = [Payload]()
    var offset = 0
    for line in text.string.components(separatedBy: "\n") {
      let range = NSRange(location: offset, length: line.utf16.count)
      offset += range.length + 1
      var parts = [Payload]()
      let type =
        range.length > 0
        ? text.attribute(block, at: range.location, effectiveRange: nil) as? String ?? "" : ""
      text.enumerateAttributes(in: range) { attrs, run, _ in
        let font = attrs[.font] as? NSFont ?? .systemFont(ofSize: 14)
        let traits = NSFontManager.shared.traits(of: font)
        var marks = [Payload]()
        if traits.contains(.boldFontMask) { marks.append(["type": "bold"]) }
        if traits.contains(.italicFontMask) { marks.append(["type": "italic"]) }
        if traits.contains(.fixedPitchFontMask) { marks.append(["type": "code"]) }
        if (attrs[.underlineStyle] as? Int ?? 0) != 0 { marks.append(["type": "underline"]) }
        if (attrs[.strikethroughStyle] as? Int ?? 0) != 0 { marks.append(["type": "strike"]) }
        if let link = attrs[.link] {
          marks.append(["type": "link", "attrs": ["href": .string(String(describing: link))]])
        }
        let value = (text.string as NSString).substring(with: run)
        for (i, piece) in value.components(separatedBy: "\u{2028}").enumerated() {
          if i > 0 { parts.append(["type": "hardBreak"]) }
          if !piece.isEmpty {
            parts.append(["type": "text", "text": .string(piece), "marks": .array(marks)])
          }
        }
      }
      let paragraph: Payload = ["type": "paragraph", "content": .array(parts)]
      switch type {
      case "heading1", "heading2", "heading3":
        content.append([
          "type": "heading", "attrs": ["level": .number(Double(type.suffix(1)) ?? 2)],
          "content": .array(parts),
        ])
      case "blockquote": content.append(["type": "blockquote", "content": .array([paragraph])])
      case "bulletList", "orderedList":
        let entry: Payload = ["type": "listItem", "content": .array([paragraph])]
        if content.last?["type"].text == type, var list = content.popLast() {
          list["content"] = .array(list["content"].list + [entry])
          content.append(list)
        } else {
          content.append(["type": .string(type), "content": .array([entry])])
        }
      default: content.append(paragraph)
      }
    }
    return ["type": "doc", "content": .array(content)]
  }
}

private final class DraftTextView: NSTextView {
  var attach: (([URL]) -> Void)?
  override func paste(_ sender: Any?) {
    if let files = NSPasteboard.general.readObjects(
      forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !files.isEmpty
    {
      attach?(files)
    } else {
      pasteAsPlainText(sender)
    }
  }
  override func clicked(onLink link: Any, at charIndex: Int) {
    setSelectedRange(NSRange(location: charIndex, length: 0))
  }
  func apply(_ action: String, link: String = "") {
    guard let storage = textStorage else { return }
    let whole = ["heading2", "orderedList", "bulletList", "blockquote"].contains(action)
    let selection = selectedRange()
    let range = whole ? (string as NSString).paragraphRange(for: selection) : selection
    guard range.length > 0, shouldChangeText(in: range, replacementString: nil) else {
      NSSound.beep()
      return
    }
    let attrs = storage.attributes(at: range.location, effectiveRange: nil)
    let manager = NSFontManager.shared
    switch action {
    case "bold", "italic":
      let trait: NSFontTraitMask = action == "bold" ? .boldFontMask : .italicFontMask
      let remove = manager.traits(of: attrs[.font] as? NSFont ?? .systemFont(ofSize: 14)).contains(
        trait)
      storage.enumerateAttribute(.font, in: range) { value, run, _ in
        let font = value as? NSFont ?? .systemFont(ofSize: 14)
        storage.addAttribute(
          .font,
          value: remove
            ? manager.convert(font, toNotHaveTrait: trait)
            : manager.convert(font, toHaveTrait: trait), range: run)
      }
    case "underline", "strike":
      let key: NSAttributedString.Key =
        action == "underline" ? .underlineStyle : .strikethroughStyle
      storage.addAttribute(key, value: (attrs[key] as? Int) == 1 ? 0 : 1, range: range)
    case "link": storage.addAttribute(.link, value: link, range: range)
    case "clear": storage.setAttributes(DraftDocument.base, range: range)
    default:
      if (attrs[DraftDocument.block] as? String) == action {
        storage.setAttributes(DraftDocument.base, range: range)
      } else {
        storage.addAttribute(DraftDocument.block, value: action, range: range)
        if action == "heading2" {
          storage.addAttribute(.font, value: NSFont.boldSystemFont(ofSize: 18), range: range)
        } else {
          let p = NSMutableParagraphStyle()
          p.headIndent = 22
          p.firstLineHeadIndent = 22
          storage.addAttribute(.paragraphStyle, value: p, range: range)
        }
      }
    }
    didChangeText()
    window?.makeFirstResponder(self)
  }
}

private struct DraftEditor: NSViewRepresentable {
  let editor: DraftTextView
  let attach: ([URL]) -> Void
  func makeNSView(context: Context) -> NSScrollView {
    let scroll = NSScrollView()
    scroll.hasVerticalScroller = true
    scroll.drawsBackground = false
    editor.backgroundColor = NSColor(white: 0.135, alpha: 1)
    editor.isRichText = true
    editor.importsGraphics = false
    editor.allowsUndo = true
    editor.isAutomaticLinkDetectionEnabled = false
    editor.isVerticallyResizable = true
    editor.autoresizingMask = .width
    editor.textContainer?.widthTracksTextView = true
    editor.textContainerInset = NSSize(width: 8, height: 10)
    editor.setAccessibilityLabel("Message")
    scroll.documentView = editor
    return scroll
  }
  func updateNSView(_ scroll: NSScrollView, context: Context) { editor.attach = attach }
  static func dismantleNSView(_ view: NSScrollView, coordinator: ()) {
    (view.documentView as? DraftTextView)?.attach = nil
  }
}

struct MailComposer: View {
  let store: MailStore
  @State private var draft: Payload
  @State private var saved: Payload
  @State private var editor = DraftTextView()
  @State private var link = ""
  @State private var addingLink = false
  @State private var showCopies = false
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var instruction = ""
  @State private var busy = false
  @State private var error = ""
  @FocusState private var recipient: Bool
  @Environment(\.dismiss) var dismiss
  init(store: MailStore, initial: Payload) {
    self.store = store
    _draft = State(initialValue: initial)
    _saved = State(initialValue: initial)
    _showCopies = State(initialValue: !initial["cc"].text.isEmpty || !initial["bcc"].text.isEmpty)
  }
  private func binding(_ key: String) -> Binding<String> {
    Binding(
      get: { draft[key].text },
      set: { value in
        let line =
          key == "subject" ? value.components(separatedBy: .newlines).joined(separator: " ") : value
        draft[key] = .string(line)
      })
  }
  private var hasCopies: Bool { !draft["cc"].text.isEmpty || !draft["bcc"].text.isEmpty }
  private var fields: [String] {
    showCopies || hasCopies ? ["to", "cc", "bcc", "subject"] : ["to", "subject"]
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack {
        Text(draft["kind"] == "reply" ? "Reply" : "New message").font(
          .system(size: 19, weight: .semibold))
        Spacer()
        Text(store.board?.name ?? "").foregroundStyle(.secondary)
        Button("Close", systemImage: "xmark") {
          if draft == saved && editor.string == DraftDocument.decode(saved).string
            && editor.undoManager?.canUndo != true
            || confirmAction(
              "Close without saving?", "Unsaved edits and new attachments will be lost.", "Close")
          {
            dismiss()
          }
        }.labelStyle(.iconOnly).buttonStyle(ToolButtonStyle())
          .keyboardShortcut(.cancelAction).help("Close  Esc")
      }
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 8) {
          fieldLabel("From")
          Picker("From", selection: binding("account")) {
            ForEach(store.boxes, id: \.id) {
              Text($0["user"].text + ($0["sending"].flag ? "" : " · Drafts only")).tag($0.id)
            }
          }.labelsHidden().disabled(!draft.id.isEmpty || draft["kind"] == "reply")
            .buttonStyle(.plain)
        }.frame(height: 34)
        ForEach(fields, id: \.self) { key in
          Divider()
          HStack(spacing: 8) {
            fieldLabel(key.capitalized)
            if key == "to" {
              TextField("Recipients", text: binding(key)).focused($recipient).accessibilityLabel(
                "To")
              if !hasCopies {
                Button(showCopies ? "Hide Cc & Bcc" : "Cc & Bcc") {
                  withAnimation(reduceMotion ? nil : .snappy(duration: 0.21, extraBounce: 0)) {
                    showCopies.toggle()
                  }
                }.buttonStyle(ToolButtonStyle(inset: 7)).font(.callout)
              }
            } else if key == "subject" {
              TextField("Add a subject", text: binding(key), axis: .vertical)
                .lineLimit(1...3).fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 7).accessibilityLabel("Subject")
            } else {
              TextField("Recipients", text: binding(key))
                .accessibilityLabel(key.capitalized)
            }
          }.frame(minHeight: 34)
        }
      }.textFieldStyle(.plain).padding(.horizontal, 14).padding(.vertical, 4)
        .background(
          .white.opacity(0.04), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
      HStack(spacing: 3) {
        ForEach(
          [
            ("bold", "bold"), ("italic", "italic"), ("underline", "underline"),
            ("strike", "strikethrough"), ("heading2", "textformat.size.larger"),
            ("bulletList", "list.bullet"), ("orderedList", "list.number"),
            ("blockquote", "text.quote"), ("link", "link"), ("clear", "eraser"),
          ], id: \.0
        ) { command in
          Button(command.0, systemImage: command.1) {
            if command.0 == "link" { addingLink = true } else { editor.apply(command.0) }
          }.help("Format selection · " + command.0)
        }
        Spacer()
        Button("Attach files", systemImage: "paperclip") {
          let panel = NSOpenPanel()
          panel.allowsMultipleSelection = true
          if panel.runModal() == .OK { attach(panel.urls) }
        }.help("Attach files")
      }.buttonStyle(ToolButtonStyle()).labelStyle(.iconOnly)
      if addingLink {
        HStack {
          TextField("https://", text: $link)
          Button("Apply link") {
            guard let url = URL(string: link), ["https", "http"].contains(url.scheme),
              url.host != nil, url.user == nil, url.password == nil
            else {
              error = "Use an HTTP or HTTPS address."
              return
            }
            editor.apply("link", link: link)
            addingLink = false
            link = ""
          }
          Button("Cancel") { addingLink = false }
        }
      }
      DraftEditor(editor: editor, attach: attach).frame(minHeight: 120).clipShape(
        RoundedRectangle(cornerRadius: 14, style: .continuous))
      if !draft["files"].list.isEmpty {
        ScrollView(.horizontal) {
          HStack {
            ForEach(Array(draft["files"].list.enumerated()), id: \.offset) { i, file in
              Button(file["name"].text + " · " + file["size"].bytes, systemImage: "xmark.circle") {
                var files = draft["files"].list
                files.remove(at: i)
                draft["files"] = .array(files)
              }.help("Remove " + file["name"].text)
            }
          }
        }
      }
      if draft["replyTo"] != .null || !draft.id.isEmpty {
        HStack {
          TextField("Instructions for the mail model", text: $instruction).textFieldStyle(.plain)
            .padding(.horizontal, 12).frame(height: 30).background(
              .white.opacity(0.05), in: Capsule())
          Button("Suggest text") { suggest() }.boardAction()
        }
      }
      if !error.isEmpty { Text(error).foregroundStyle(.orange).lineLimit(4) }
      HStack {
        if !saved.id.isEmpty { Button("Discard…", role: .destructive) { finish("discard") } }
        if busy { ProgressView().controlSize(.small) }
        Spacer()
        Button("Save draft") { finish("save") }.keyboardShortcut("s").boardAction()
        Button("Review & send…") { finish("send") }.buttonStyle(.borderedProminent)
          .buttonBorderShape(.capsule).controlSize(.large)
          .disabled(!store.boxes.contains { $0.id == draft["account"].text && $0["sending"].flag })
      }
    }.padding(20).frame(minWidth: 480, idealWidth: 630, minHeight: 455, idealHeight: 570)
      .disabled(busy).interactiveDismissDisabled()
      .dropDestination(for: URL.self) { urls, _ in
        attach(urls)
        return true
      }
      .onAppear {
        editor.textStorage?.setAttributedString(DraftDocument.decode(draft))
        editor.typingAttributes = DraftDocument.base
        recipient = draft["to"].text.isEmpty
      }
  }
  private func fieldLabel(_ name: String) -> some View {
    Text(name).foregroundStyle(.secondary).frame(width: 50, alignment: .leading)
  }

  private func attach(_ urls: [URL]) {
    guard !busy else { return }
    let prior = draft["files"].list
    perform {
      let files = try await Task.detached {
        var next = prior
        var total = prior.reduce(0) { $0 + $1["size"].int }
        for url in urls {
          guard url.isFileURL, next.count < 20,
            try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true
          else { throw BoardError("Choose up to 20 regular files.") }
          let handle = try FileHandle(forReadingFrom: url)
          defer { try? handle.close() }
          let data = try handle.read(upToCount: 18 * 1024 * 1024 - total + 1) ?? Data()
          total += data.count
          guard total <= 18 * 1024 * 1024 else {
            throw BoardError("Attachments can total up to 18 MB.")
          }
          next.append([
            "name": .string(url.lastPathComponent), "size": .number(Double(data.count)),
            "data": .string(data.base64EncodedString()),
          ])
        }
        return next
      }.value
      draft["files"] = .array(files)
    }
  }
  func suggest() {
    guard
      confirmAction(
        "Request a draft?",
        "Send the current text and instructions to the mail model. This replaces the editor text and formatting.",
        "Suggest text")
    else { return }
    perform {
      let path =
        draft.id.isEmpty
        ? "mail/" + draft["replyTo"].text.segment : "mail/drafts/" + draft.id.segment
      let reply = try await store.api.call(
        path + "/write", "POST",
        ["instruction": .string(instruction), "current": .string(editor.string)])
      guard !reply["draft"].text.isEmpty else { throw BoardError("No suggestion returned.") }
      editor.textStorage?.setAttributedString(
        NSAttributedString(string: reply["draft"].text, attributes: DraftDocument.base))
    }
  }
  func perform(_ job: @escaping @MainActor () async throws -> Void) {
    guard !busy else { return }
    busy = true
    editor.isEditable = false
    error = ""
    Task {
      defer {
        busy = false
        editor.isEditable = true
      }
      do { try await job() } catch { self.error = error.localizedDescription }
    }
  }
  func finish(_ action: String) {
    perform {
      guard let board = store.board, let dashboard = board.dashboard, dashboard.canInteract(board)
      else { throw BoardError("Return to the original dashboard.") }
      if action != "discard" {
        var body = draft.picking([
          "id", "base", "kind", "account", "to", "cc", "bcc", "subject", "files", "replyTo",
          "messageId",
        ])
        body["doc"] = DraftDocument.encode(editor.attributedString())
        body["files"] = .array(draft["files"].list)
        let response = try await store.api.call("mail/compose", "POST", body)
        guard !response["draft"].id.isEmpty else {
          throw BoardError("The dashboard couldn’t save this draft.")
        }
        saved = response["draft"]
        draft = saved
      }
      if action != "save" {
        guard try await dashboard.approve(action, item: saved, board: board) else {
          error = "Cancelled. Your saved draft is still available."
          return
        }
      }
      board.feedback =
        action == "save" ? "Draft saved" : action == "send" ? "Sent" : "Draft discarded"
      dismiss()
      await store.load(fresh: true)
    }
  }
}
