import ImageIO
import SwiftUI
import UniformTypeIdentifiers

struct AskPhoto: Identifiable, Sendable {
  let id = newID()
  let content: String
  let preview: CGImage
}

struct AskTurn: Identifiable {
  let id = newID()
  let text: String
  let model: String
  var photos: [AskPhoto] = []
  var confirm = false
  var answer = ""
  var info: Payload = .null
  var failed = false
  var stopped = false
}

@MainActor @Observable
final class AskStore {
  let api: DashboardAPI
  weak var board: NativeBoard?
  var draft = ""
  var focus = 0
  var model = ""
  var photoModel: Payload? {
    choices["models"].list.first { $0.id == choices["routes"]["vision"].text }
  }
  var choices: Payload = .null
  var photos = [AskPhoto]()
  var queue = [AskTurn]()
  var turns = [AskTurn]()
  var activity = ""
  var busy = false
  @ObservationIgnored private var current: Task<Void, Never>?
  init(api: DashboardAPI) { self.api = api }

  func load() async {
    do { choices = try await api.call("chat/models") } catch { board?.report(error) }
  }
  func send() {
    let text = draft.boardTrim
    if photos.isEmpty && (text == "/setup" || text.hasPrefix("/setup ")) {
      board?.showSetup(String(text.dropFirst(6)).boardTrim)
    } else {
      guard !text.isEmpty || !photos.isEmpty else { return }
      guard photos.isEmpty || photoModel != nil else {
        board?.error = "Choose a photo model in AI defaults before sending."
        return
      }
      // Pin the approved destination at queue time. Rust rejects a photo if
      // the dashboard's vision route changes before the request starts.
      enqueue(
        AskTurn(text: text, model: photos.isEmpty ? model : (photoModel?.id ?? ""), photos: photos))
    }
    draft = ""
    photos.removeAll()
  }
  func reply(_ text: String, confirm: Bool = false) {
    enqueue(AskTurn(text: text, model: "", confirm: confirm))
  }
  func enqueue(_ turn: AskTurn) {
    queue.append(turn)
    drain()
  }
  private func drain() {
    guard !busy, !queue.isEmpty else { return }
    busy = true
    let turn = queue.removeFirst()
    let previous = turns.last?.id
    let index = turns.count
    turns.append(turn)
    activity = "Waiting for reply…"
    var body: Payload = [
      "id": .string(turn.id), "text": .string(turn.text), "quiet": .bool(true),
      "confirm": .bool(turn.confirm), "images": .strings(turn.photos.map(\.content)),
    ]
    if let previous { body["previous"] = .string(previous) }
    if !turn.model.isEmpty { body["model"] = .string(turn.model) }
    current = Task {
      defer {
        busy = false
        activity = ""
        current = nil
        if !Task.isCancelled { drain() }
      }
      do {
        try await api.follow("chat", body, run: turn.id) { [weak self] event in
          guard let self, self.turns.indices.contains(index) else { return }
          switch event["type"].text {
          case "delta": self.turns[index].answer += event["text"].text
          case "activity": self.activity = event["label"].text
          case "state", "done":
            self.turns[index].answer = event["text"].text
            self.turns[index].info = event["mail"]
            self.turns[index].stopped = event["stopped"].flag
            self.turns[index].failed = event["failed"].flag
            self.activity = event["activity"].text
          default: break
          }
        }
        let info = turns[index].info
        if info != .null {
          await board?.refresh()
          if info["statusChange"] != .null || !info["drafts"].list.isEmpty {
            await board?.inbox.load(fresh: true)
          }
        }
        if board?.view.window?.isKeyWindow != true { board?.notify("Your reply is ready.") }
      } catch {
        if !Task.isCancelled {
          if (error as? BoardError)?.code == 401 { board?.report(error) }
          turns[index].failed = true
          turns[index].answer = error.localizedDescription
        }
      }
    }
  }
  func stop() {
    guard let last = turns.last else { return }
    queue.removeAll()
    board?.execute {
      try await self.api.call("chat/runs/" + last.id + "/stop", "POST", [:])
      if self.turns.last?.id == last.id {
        self.turns[self.turns.count - 1].info["confirm"] = .bool(false)
      }
    }
  }
  func cancel() {
    queue.removeAll()
    current?.cancel()
  }
  func reset() async throws {
    guard !busy else { return }
    busy = true
    defer {
      busy = false
      drain()
    }
    try await api.call("chat/reset", "POST", [:])
    turns.removeAll()
  }
  func add(_ urls: [URL]) {
    board?.execute {
      let list = try await Task.detached {
        try urls.prefix(4).map { url in
          guard url.isFileURL, let src = CGImageSourceCreateWithURL(url as CFURL, nil),
            let image = CGImageSourceCreateThumbnailAtIndex(
              src, 0,
              [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1600,
              ] as CFDictionary),
            let data = NSBitmapImageRep(cgImage: image).representation(
              using: .jpeg, properties: [.compressionFactor: 0.8])
          else { throw BoardError("Choose a supported image.") }
          guard data.count < 4_499_970,
            let thumb = CGImageSourceCreateThumbnailAtIndex(
              src, 0,
              [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 160,
              ] as CFDictionary)
          else { throw BoardError("This image is too large. Try a smaller one.") }
          return AskPhoto(
            content: "data:image/jpeg;base64," + data.base64EncodedString(), preview: thumb)
        }
      }.value
      guard urls.count + self.photos.count <= 4 else {
        throw BoardError("Choose up to four images.")
      }
      self.photos += list
    }
  }
}

struct AskView: View {
  @Bindable var store: AskStore
  let board: NativeBoard
  @FocusState private var typing: Bool
  @State private var following = true
  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Text("Ask").font(.title2.bold())
        Spacer()
        Button("Set up Logios with AI", systemImage: "wand.and.stars") {
          board.setupTools(store.draft)
        }.help("Use this for setup")
        Button("Chat access", systemImage: "checkmark.shield") { board.settings(.access) }.help(
          "Chat access")
        Button("New conversation", systemImage: "square.and.pencil") {
          if confirmAction(
            "Start a new chat?", "Clear this conversation on \(board.name).", "New chat")
          {
            board.execute { try await store.reset() }
          }
        }.disabled(store.busy).help("New conversation")
        Button("Close Ask", systemImage: "xmark") { board.asking = false }
      }.labelStyle(.iconOnly).buttonStyle(.borderless).padding(16)
      ScrollViewReader { reader in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 16) {
            ForEach(board.snapshot["feed"].list, id: \.id) { message in
              BoardCard(message.title, "bell") { Text(message["text"].text) }
            }
            if store.turns.isEmpty {
              VStack(alignment: .leading, spacing: 14) {
                Text("What do you need?").font(.title2.weight(.medium))
                Button("Set up Logios with AI", systemImage: "sparkles") {
                  board.setupTools(store.draft)
                }
                Button("Check my services", systemImage: "square.grid.2x2") {
                  store.draft = "Check my services"
                  typing = true
                }
                Button("Review my inbox", systemImage: "tray") {
                  store.draft = "What needs me in my inboxes?"
                  typing = true
                }
              }.buttonStyle(.borderless).padding(.top, 30)
            }
            ForEach(store.turns) { turn in
              VStack(alignment: .trailing) {
                if !turn.photos.isEmpty { thumbnails(turn.photos, editing: false) }
                if !turn.text.isEmpty {
                  Text(turn.text).textSelection(.enabled).padding(12).background(
                    .white.opacity(0.09), in: RoundedRectangle(cornerRadius: 14))
                }
              }.frame(maxWidth: .infinity, alignment: .trailing)
              if !turn.answer.isEmpty {
                AnswerView(
                  text: turn.answer, streaming: store.busy && store.turns.last?.id == turn.id)
              }
              if turn.stopped { Text("Stopped").foregroundStyle(.secondary) }
              if turn.failed {
                Button("Try again") {
                  store.enqueue(AskTurn(text: turn.text, model: turn.model, photos: turn.photos))
                }
              }
              if turn.info != .null { AskActions(turn: turn, store: store, board: board) }
            }
            if store.busy {
              HStack {
                ProgressView().controlSize(.small)
                Text(store.activity).foregroundStyle(.secondary)
              }
            }
            Color.clear.frame(height: 1).id("end")
          }.padding(16).frame(maxWidth: .infinity, alignment: .leading)
        }.onScrollGeometryChange(for: Bool.self) { g in
          g.contentOffset.y + g.containerSize.height >= g.contentSize.height - 70
        } action: { _, near in
          following = near
        }
        .onChange(of: store.turns.last?.answer) {
          if following { reader.scrollTo("end", anchor: .bottom) }
        }
        .onChange(of: store.turns.count) { reader.scrollTo("end", anchor: .bottom) }
        .onAppear { reader.scrollTo("end", anchor: .bottom) }
      }
      ForEach(store.queue) { turn in
        HStack {
          Text(turn.text.or("Photo")).lineLimit(1)
          Spacer()
          Button("Remove from queue", systemImage: "xmark.circle") {
            store.queue.removeAll { $0.id == turn.id }
          }.labelStyle(.iconOnly)
        }.padding(.horizontal)
      }
      composer
    }.background(Color(white: 0.045))
      .task {
        typing = true
        await store.load()
      }
      .onChange(of: store.focus) { typing = true }
      .dropDestination(for: URL.self) { urls, _ in
        store.add(urls)
        return true
      }
  }
  private func thumbnails(_ photos: [AskPhoto], editing: Bool) -> some View {
    HStack(spacing: 10) {
      ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
        Image(decorative: photo.preview, scale: 2)
          .resizable().scaledToFill().frame(width: 50, height: 50)
          .clipShape(RoundedRectangle(cornerRadius: 8))
          .accessibilityLabel("Image \(index + 1)")
          .overlay(alignment: .topTrailing) {
            if editing {
              Button("Remove image \(index + 1)", systemImage: "xmark.circle.fill") {
                store.photos.removeAll { $0.id == photo.id }
              }.labelStyle(.iconOnly).buttonStyle(.plain).symbolRenderingMode(.palette)
                .foregroundStyle(.white, .black).offset(x: 4, y: -4)
            }
          }
      }
    }
  }
  private var composer: some View {
    VStack(spacing: 12) {
      let photo = !store.photos.isEmpty
      HStack {
        if photo {
          Label(store.photoModel?["label"].text ?? "No photo model", systemImage: "photo")
            .lineLimit(1)
          Spacer()
        } else {
          Picker("Model", selection: $store.model) {
            Text("Default").tag("")
            ForEach(store.choices["models"].list, id: \.id) { Text($0["label"].text).tag($0.id) }
          }
        }
        Button("AI defaults", systemImage: "gearshape") { board.settings(.models) }.labelStyle(
          .iconOnly)
      }
      let choice = photo ? (store.photoModel?.id ?? "off") : store.model
      let route = choice.or(store.choices["routes"][photo ? "vision" : "chat"].text)
      if route.hasPrefix("chatgpt:") {
        HStack {
          Text("Using ChatGPT plan")
          Link("Manage usage", destination: URL(string: "https://chatgpt.com/settings/usage")!)
        }.font(.caption)
      } else if route == "off" {
        Button(photo ? "Choose a photo model…" : "Set up chat…") { board.settings(.models) }
          .buttonStyle(.borderless)
      }
      if photo { thumbnails(store.photos, editing: true) }
      TextField("Ask Logios", text: $store.draft, axis: .vertical).focused($typing).lineLimit(2...7)
        .textFieldStyle(.plain)
        .onKeyPress(keys: [.return]) { key in
          guard board.voice.destination != .ask, !key.modifiers.contains(.shift) else {
            return .ignored
          }
          store.send()
          return .handled
        }
      HStack {
        Button("Attach photos", systemImage: "photo") {
          let panel = NSOpenPanel()
          panel.allowedContentTypes = [.image]
          panel.allowsMultipleSelection = true
          if panel.runModal() == .OK { store.add(panel.urls) }
        }.labelStyle(.iconOnly)
        VoiceControls(board: board, target: .ask)
        Spacer()
        if store.busy { Button("Stop") { store.stop() } }
        if board.voice.destination != .ask {
          Button(store.busy ? "Queue" : "Send", systemImage: "arrow.up") { store.send() }
            .disabled(photo ? store.photoModel == nil : store.draft.boardTrim.isEmpty).buttonStyle(
              .borderedProminent)
        }
      }
    }.padding(14).background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 14)).padding(
      12)
  }
}

private struct AskActions: View {
  let turn: AskTurn, store: AskStore, board: NativeBoard
  var info: Payload { turn.info }
  var current: Bool {
    !store.busy && store.turns.last?.id == turn.id && !turn.failed && !turn.stopped
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if !info["coverage"].text.isEmpty { Text(info["coverage"].text).foregroundStyle(.secondary) }
      ForEach(info["gaps"].list.map(\.text), id: \.self) { Text($0).foregroundStyle(.orange) }
      ForEach(Array(info["results"].list.enumerated()), id: \.offset) { i, result in
        BoardCard(result["subject"].text, "envelope") {
          Text(result["from"].text + " · " + result["mailbox"].text).font(.callout)
          if current && info["statusAction"] == .null {
            HStack {
              Button("Read") { store.reply("Read message #\(i+1)") }
              Button("Thread") { store.reply("Show thread #\(i+1)") }
              if !result["sent"].flag {
                Button("Draft") { store.reply("Draft a reply to message #\(i+1)") }
              }
              if result["canMarkDone"].flag {
                Button("Done") { store.reply("Mark message #\(i+1) done") }
              }
            }
          }
        }
      }
      if current {
        if info["confirm"].flag {
          HStack {
            Button(info["statusAction"].text.or("Allow once")) {
              store.reply(info["statusAction"].text.or("Allow once"), confirm: true)
            }
            Button("Cancel") { store.stop() }
            if info["statusAction"] == .null { Button("Chat access") { board.settings(.access) } }
          }
        }
        if info["undoDone"].flag { Button("Undo") { store.reply("Undo marking done") } }
        if info["canMarkDone"].flag { Button("Mark done…") { store.reply("Mark these done") } }
        if info["readMore"].flag {
          Button("Continue reading") { store.reply("Continue reading message #1") }
        }
        if info["more"].flag && !info["confirm"].flag {
          Button("Continue search") { store.reply("Continue search for older results") }
        }
        if !info["allow"].text.isEmpty { Button("Enable mail in chat…") { allow() } }
      }
      if !info["open"].text.isEmpty {
        Button("Open " + info["open"].text) {
          switch info["open"].text {
          case "setup": board.showSetup(info["goal"].text)
          case "access": board.settings(.access)
          case "home": board.go(.home)
          case "machines": board.go(.machines)
          case "code": board.go(.code)
          case "alerts", "schedule": board.settings(.preferences)
          case "mail": board.settings(.services, service: "mail")
          default: board.settings(.services)
          }
        }
      }
      ForEach(info["drafts"].list, id: \.id) { draft in
        BoardRow(title: draft["subject"].text, detail: draft["preview"].text) {
          board.execute {
            let item = try await board.api.call("drafts/" + draft.id.segment)["draft"]
            guard !item.id.isEmpty else { throw BoardError("This draft is no longer available.") }
            board.go(.mail)
            board.inbox.compose(item)
          }
        }
      }
    }
  }
  func allow() {
    board.execute {
      let ai = try await board.api.call("chat/models")
      guard let model = ai["models"].list.first(where: { $0.id == info["allow"].text }),
        ai["routes"]["chat"] == info["allow"], ai["routes"]["mail"] == "off"
      else { throw BoardError("AI defaults changed. Check the selected models.") }
      guard
        confirmAction(
          "Allow \(model["label"].text) to read mail?",
          "Share relevant excerpts for chat and drafts. Use a trusted profile with tools disabled. Automation stays off.",
          "Allow")
      else { return }
      try await board.api.call("models/setup", "PUT", ["id": info["allow"], "mail": .bool(true)])
      store.reply(turn.text)
    }
  }
}
