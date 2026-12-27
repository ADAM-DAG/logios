import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

struct AskTurn: Identifiable {
  let id = newID()
  let text: String
  let model: String
  var photos: [String] = []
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
  var photoModel = ""
  var choices: Payload = .null
  var photos = [String]()
  var queue = [AskTurn]()
  var turns = [AskTurn]()
  var activity = ""
  var busy = false
  var recorder: Capture?
  var converting = false
  @ObservationIgnored private var limit: Task<Void, Never>?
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
      enqueue(AskTurn(text: text, model: photos.isEmpty ? model : photoModel, photos: photos))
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
      "confirm": .bool(turn.confirm), "images": .strings(turn.photos),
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
  func cancelRecording() {
    limit?.cancel()
    limit = nil
    _ = recorder?.stop()
    recorder = nil
  }
  func cancel() {
    cancelRecording()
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
  func record() {
    guard let board else { return }
    if let recorder {
      limit?.cancel()
      self.recorder = nil
      let buffer = recorder.stop()
      converting = true
      board.execute {
        defer { self.converting = false }
        let audio = await Task.detached { buffer.wav() }.value
        guard board.dashboard?.canInteract(board) == true else { throw CancellationError() }
        let text = try await board.dashboard?.speechTest(
          audio, host: board.host == nil ? "" : board.name)
        self.draft += (self.draft.isEmpty ? "" : " ") + (text ?? "")
      }
    } else {
      guard
        confirmAction(
          "Dictate into Ask?",
          "Stop to send this recording to the speech service on \(board.name).", "Record")
      else { return }
      board.execute { [self, board] in
        guard await AVCaptureDevice.requestAccess(for: .audio),
          board.dashboard?.canInteract(board) == true,
          board.asking, board.dashboard?.settingsVisible == false, self.recorder == nil,
          let mic = Microphone.selected("auto", devices: Microphone.list())
        else { throw BoardError("Check microphone access in Settings.") }
        let capture = try Capture(mic)
        try capture.start()
        self.recorder = capture
        self.limit = Task { [weak self, weak capture, weak board] in
          do { try await Task.sleep(for: .seconds(290)) } catch { return }
          guard let capture, self?.recorder === capture else { return }
          self?.cancelRecording()
          board?.error = "Recording limit reached. Try a shorter message."
        }
      }
    }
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
          return "data:image/jpeg;base64," + data.base64EncodedString()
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
                if !turn.photos.isEmpty { Text("\(turn.photos.count) images").font(.caption) }
                Text(turn.text).textSelection(.enabled).padding(12).background(
                  .white.opacity(0.09), in: RoundedRectangle(cornerRadius: 14))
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
          Text(turn.text).lineLimit(1)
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
      .onDisappear { store.cancelRecording() }
      .dropDestination(for: URL.self) { urls, _ in
        store.add(urls)
        return true
      }
  }
  private var composer: some View {
    VStack(spacing: 12) {
      let photo = !store.photos.isEmpty
      HStack {
        Picker(photo ? "Photo" : "Model", selection: photo ? $store.photoModel : $store.model) {
          Text("Default").tag("")
          ForEach(store.choices["models"].list, id: \.id) { Text($0["label"].text).tag($0.id) }
        }
        Button("AI defaults", systemImage: "gearshape") { board.settings(.models) }.labelStyle(
          .iconOnly)
      }
      if photo {
        HStack {
          ForEach(store.photos.indices, id: \.self) { i in
            Button("Image \(i+1)", systemImage: "xmark.circle") { store.photos.remove(at: i) }
          }
        }
      }
      TextField("Ask Logios", text: $store.draft, axis: .vertical).focused($typing).lineLimit(2...7)
        .textFieldStyle(.plain)
        .onKeyPress(keys: [.return]) { key in
          guard !key.modifiers.contains(.shift) else { return .ignored }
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
        if board.overview["services"].list.contains(where: {
          $0.id == "speech" && $0["status"] == "up"
        }) {
          Button(
            store.recorder == nil ? "Dictate" : "Transcribe",
            systemImage: store.recorder == nil ? "mic" : "stop.fill"
          ) { store.record() }.disabled(store.converting)
          if store.recorder != nil { Button("Cancel") { store.cancelRecording() } }
        }
        Spacer()
        if store.busy { Button("Stop") { store.stop() } }
        Button(store.busy ? "Queue" : "Send", systemImage: "arrow.up") { store.send() }
          .disabled(store.draft.boardTrim.isEmpty && !photo).buttonStyle(.borderedProminent)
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
