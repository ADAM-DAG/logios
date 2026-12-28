import PhotosUI
import SwiftUI

/// A direct line to Hermes: one persistent session, replies stream in with
/// what Hermes is doing while it works.
struct HermesView: View {
    @Environment(AppStore.self) private var store
    @FocusState private var focused: Bool
    @State private var showingChats = false
    /// Follow new text to the bottom; off once he scrolls up to read, back on at the bottom.
    @State private var following = true
    @State private var nearBottom = true
    /// Where you last touched the chat; the eye glances there.
    @State private var glance: HermesEye.Glance?

    private static let starters: [(icon: String, text: String)] = [
        ("tray", "What needs me in my inbox?"),
        ("envelope", "Summarise today's mail"),
        ("cpu", "What's running on the server?"),
        ("pencil.line", "Draft replies for the mail that needs me"),
    ]

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        if store.chat.isEmpty {
                            empty
                        }
                        // A reply is one card from the start: the eye and "Thinking" first,
                        // then the words grow inside it.
                        ForEach(store.chat) { m in
                            MessageRow(message: m)
                                .id(m.id)
                                .transition(.opacity.combined(with: .offset(y: 8)))
                        }
                        Color.clear.frame(height: 1).id("end")
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .padding(.bottom, 12)
                    .animation(Motion.smooth, value: store.chat.count)
                }
                // Ways out of the keyboard: drag the chat down (even when it's empty),
                // tap the chat, or a long swipe right. Back is a swipe from the left edge.
                .scrollDismissesKeyboard(.interactively)
                .scrollBounceBehavior(.always)
                .contentShape(Rectangle())
                .onTapGesture { focused = false }
                .simultaneousGesture(SpatialTapGesture(coordinateSpace: .global).onEnded { v in
                    glance = .init(point: v.location, id: (glance?.id ?? 0) + 1)
                })
                .simultaneousGesture(
                    DragGesture(minimumDistance: 24, coordinateSpace: .global).onEnded { v in
                        let dx = v.translation.width
                        guard abs(v.translation.height) < dx * 0.5 else { return }
                        // Back only from the screen's left edge, like the system swipe, so
                        // dragging over text to select it never leaves the chat.
                        if !focused, v.startLocation.x < 28, dx > 80 {
                            Haptics.tap()
                            store.tab = store.tabBeforeHermes
                        } else if focused, dx > 120 {
                            Haptics.tap()
                            focused = false
                        }
                    }
                )
                .defaultScrollAnchor(.bottom)
                .scrollEdgeEffectStyle(.soft, for: .top)
                // As the reply grows a little each frame, keep its last line in view,
                // unless he has scrolled up to read.
                .onScrollGeometryChange(for: Bool.self) { g in
                    g.contentOffset.y + g.containerSize.height >= g.contentSize.height - 60
                } action: { _, v in nearBottom = v }
                .onScrollPhaseChange { _, phase in
                    if phase == .idle { following = nearBottom }
                }
                .onScrollGeometryChange(for: CGFloat.self) { $0.contentSize.height } action: { _, _ in
                    if following { proxy.scrollTo("end", anchor: .bottom) }
                }
                .onChange(of: store.chat.count) { _, _ in
                    following = true
                    withAnimation(Motion.smooth) { proxy.scrollTo("end", anchor: .bottom) }
                }
                // A notification opened a reply or a scheduled message: its top in view.
                .task(id: store.chatFocus) {
                    guard let focus = store.chatFocus else { return }
                    // Once the chat, or the message that just came in, is laid out.
                    try? await Task.sleep(for: .milliseconds(350))
                    guard !Task.isCancelled else { return }
                    following = false
                    withAnimation(Motion.smooth) { proxy.scrollTo(focus.id, anchor: .top) }
                    store.chatFocus = nil
                }
            }
            // Another chat swaps in whole, in one crossfade, instead of every
            // message re-laying out its text.
            .id(store.chatThread.id)
            .transition(.opacity)
            .background(Palette.bg)
            .safeAreaInset(edge: .bottom, spacing: 0) { Composer(focused: $focused).id(store.chatThread.id) }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Back", systemImage: "chevron.backward") {
                        Haptics.tap()
                        focused = false
                        store.tab = store.tabBeforeHermes
                    }
                }
                ToolbarItem(placement: .principal) { ModelMenu() }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if !store.pastChats.isEmpty {
                        Button("Chats", systemImage: "clock.arrow.circlepath") {
                            Haptics.tap()
                            showingChats = true
                        }
                    }
                    if !store.chat.isEmpty {
                        Button("New chat", systemImage: "square.and.pencil") {
                            Haptics.tap()
                            store.newChat()
                        }
                    }
                }
            }
            .sheet(isPresented: $showingChats) {
                ChatList().presentationDetents([.medium, .large])
            }
        }
        .onAppear { store.resumeChat() }
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 0) {
            HermesEye(
                size: 132,
                mood: store.source(.hermes) != nil ? .asleep : focused ? .listening : .idle,
                glance: glance,
                reading: store.chatDraft.count
            )
                .frame(maxWidth: .infinity)
                .padding(.bottom, 28)
            Text(store.source(.hermes) != nil ? "Hermes can't be reached right now." : "Ask about your mail, threads or the server.")
                .font(.title3.weight(.medium))
                .foregroundStyle(Palette.t1)
                .padding(.top, 18)
            VStack(spacing: 0) {
                ForEach(Self.starters, id: \.text) { s in
                    Button { store.sendChat(s.text) } label: {
                        HStack(spacing: 14) {
                            Image(systemName: s.icon).font(.system(size: 15)).foregroundStyle(Palette.t3).frame(width: 20)
                            Text(s.text).font(.body).foregroundStyle(Palette.t2).multilineTextAlignment(.leading)
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10)
                        .frame(minHeight: 48)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PressStyle(scale: 0.98, highlight: Palette.fill))
                }
            }
            .padding(.horizontal, -10)
            .padding(.top, 14)
        }
        .padding(.top, 24)
        .rise(0)
    }
}

private struct Composer: View {
    @Environment(AppStore.self) private var store
    var focused: FocusState<Bool>.Binding
    /// What was just sent, and when. The keyboard can commit its pending word or
    /// dictation after the field is cleared, which put the message back in it.
    @State private var sent: (text: String, at: Date)?
    @State private var dictation = Dictation()
    @Environment(\.scenePhase) private var phase
    @State private var picking = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var shooting = false
    @State private var loadingPhotos = false

    private static let maxPhotos = 4

    var body: some View {
        @Bindable var store = store
        let hasText = !store.chatDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let photos = store.chatAttachments
        let thread = store.chatThread.id
        let canSend = hasText || !photos.isEmpty
        let listening = dictation.recording

        VStack(alignment: .leading, spacing: 0) {
            if !photos.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(photos) { p in
                            Image(uiImage: p.preview)
                                .resizable()
                                .scaledToFill()
                                .frame(width: 60, height: 60)
                                .clipShape(RoundedRectangle(cornerRadius: Radius.control, style: .continuous))
                                .overlay(alignment: .topTrailing) {
                                    Button {
                                        Haptics.tap()
                                        withAnimation(Motion.snappy) { store.chatAttachments.removeAll { $0.id == p.id } }
                                    } label: {
                                        Image(systemName: "xmark")
                                            .font(.system(size: 9, weight: .bold))
                                            .foregroundStyle(.white)
                                            .frame(width: 20, height: 20)
                                            .background(.black.opacity(0.7), in: Circle())
                                    }
                                    .buttonStyle(.plain)
                                    .padding(4)
                                    .accessibilityLabel("Remove photo")
                                }
                                .transition(.scale(scale: 0.85).combined(with: .opacity))
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.top, 12)
                    .padding(.bottom, 2)
                }
                .transition(.opacity)
                let model = store.chatModels?.models.first { $0.id == store.chatModels?.routes?.vision }
                Text(model.map { "Photo · " + $0.label } ?? (store.loadingModels ? "Checking photo model…" : "Choose a photo model in AI defaults."))
                    .font(.footnote)
                    .foregroundStyle(Palette.t2)
                    .padding(.horizontal, 14)
            }

            HStack(alignment: .bottom, spacing: 4) {
                Menu {
                    Button("Photo Library", systemImage: "photo.on.rectangle") { picking = true }
                    if CameraPicker.available {
                        Button("Take Photo", systemImage: "camera") { shooting = true }
                    }
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 17, weight: .medium))
                        .foregroundStyle(photos.count >= Self.maxPhotos ? Palette.t4 : Palette.t2)
                        .frame(width: 34, height: 34)
                        .contentShape(Circle())
                }
                .disabled(loadingPhotos || photos.count >= Self.maxPhotos)
                .accessibilityLabel("Add photo")
                .padding(.leading, 6)
                .padding(.bottom, 6)

                TextField(listening ? "Listening" : "Message Hermes", text: $store.chatDraft, axis: .vertical)
                    .font(.body)
                    .lineLimit(1...6)
                    .focused(focused)
                    .padding(.vertical, 11)

                Button(action: { primary(canSend: canSend) }) {
                    Group {
                        if loadingPhotos {
                            ProgressView().controlSize(.small)
                        } else if listening {
                            Image(systemName: "waveform").font(.system(size: 15, weight: .semibold))
                                .symbolEffect(.variableColor.iterative, options: .repeat(.continuous))
                        } else if canSend {
                            Image(systemName: "arrow.up").font(.system(size: 15, weight: .bold))
                        } else {
                            Image(systemName: "mic.fill").font(.system(size: 15, weight: .semibold))
                        }
                    }
                    .foregroundStyle(listening || canSend ? .black : Palette.t1)
                    .frame(width: 34, height: 34)
                    .background(listening || canSend ? Color.white : Palette.fill, in: Circle())
                    .contentTransition(.symbolEffect(.replace))
                }
                .buttonStyle(PressStyle(scale: 0.88))
                .disabled(loadingPhotos)
                .accessibilityLabel(loadingPhotos ? "Loading photos" : listening ? "Stop dictation" : canSend ? "Send" : "Dictate")
                .padding(.trailing, 6)
                .padding(.bottom, 6)
            }
        }
        .animation(Motion.smooth, value: photos.map(\.id))
        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: Radius.field, style: .continuous))
        .onChange(of: store.chatDraft) { _, new in
            guard let sent, Date().timeIntervalSince(sent.at) < 1.5 else { return }
            let back = new.trimmingCharacters(in: .whitespacesAndNewlines)
            if !back.isEmpty, sent.text.contains(back) { store.chatDraft = "" }
        }
        .photosPicker(isPresented: $picking, selection: $picked, maxSelectionCount: max(1, Self.maxPhotos - photos.count), matching: .images)
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            picked = []
            loadingPhotos = true
            Task {
                defer { loadingPhotos = false }
                let loaded = await ChatAttachment.load(items)
                guard store.chatThread.id == thread else { return }
                guard loaded.count == items.count else {
                    store.show("Couldn’t load all the photos. Select them again.")
                    return
                }
                let room = Self.maxPhotos - store.chatAttachments.count
                store.chatAttachments += loaded.prefix(max(0, room))
            }
        }
        .fullScreenCover(isPresented: $shooting) {
            CameraPicker { image in
                loadingPhotos = true
                Task {
                    defer { loadingPhotos = false }
                    let made = await Task.detached(priority: .userInitiated) { ChatAttachment(image: image) }.value
                    guard store.chatThread.id == thread else { return }
                    guard let made else { store.show("Couldn’t load the photo. Try again."); return }
                    if store.chatAttachments.count < Self.maxPhotos { store.chatAttachments.append(made) }
                }
            }
            .ignoresSafeArea()
        }
        .onDisappear { dictation.stop() }
        .onChange(of: phase) { _, value in if value == .background { dictation.stop() } }
        .onChange(of: store.chatThread.id) { _, _ in dictation.stop() }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .padding(.top, 6)
    }

    /// The round button: stop listening, send, or start listening. Sending works
    /// while Hermes is answering; the message goes out when that reply ends.
    private func primary(canSend: Bool) {
        Haptics.tap()
        if dictation.recording {
            dictation.stop()
        } else if canSend {
            dictation.stop()
            let text = store.chatDraft
            guard store.sendChat(text, images: store.chatAttachments) else { return }
            sent = (text, .now)
            store.chatDraft = ""
            store.chatAttachments = []
        } else {
            let base = store.chatDraft.trimmingCharacters(in: .whitespacesAndNewlines)
            let thread = store.chatThread.id
            Task {
                guard store.chatThread.id == thread, store.tab == .hermes else { return }
                let failure = await dictation.start(onText: { spoken in
                    guard store.chatThread.id == thread, store.tab == .hermes else { return }
                    store.chatDraft = base.isEmpty ? spoken : base + " " + spoken
                }, onSilentFail: {
                    store.show("Dictation stopped before it heard anything. Try again.")
                })
                switch failure {
                case .denied: store.show("Allow the microphone and speech recognition for Logios in Settings.")
                case .needsLocalRecognition: store.show("On-device dictation isn’t available for this language.")
                case .unavailable: store.show("Dictation isn't available right now.")
                case nil: break
                }
            }
        }
    }
}

private struct MessageRow: View {
    var message: ChatMessage

    var body: some View {
        if message.role == .me {
            VStack(alignment: .trailing, spacing: 6) {
                if let images = message.images, !images.isEmpty {
                    let side: CGFloat = images.count == 1 ? 200 : 110
                    HStack(spacing: 6) {
                        ForEach(Array(images.enumerated()), id: \.offset) { _, b64 in
                            ChatPhoto(base64: b64)
                                .frame(width: side, height: side)
                                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                        }
                    }
                }
                if !message.text.isEmpty {
                    Text(message.text)
                        .font(.body)
                        .foregroundStyle(Palette.t1)
                        .textSelection(.enabled)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(Palette.raise2, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                }
                if message.error && message.images != nil {
                    Text("Photo message wasn’t sent. Attach the photos again.")
                        .font(.footnote)
                        .foregroundStyle(Palette.t2)
                }
            }
            .opacity(message.queued == true ? 0.5 : 1)
            .animation(.easeOut(duration: 0.25), value: message.queued)
            .padding(.leading, 48)
            .frame(maxWidth: .infinity, alignment: .trailing)
        } else {
            HermesReply(message: message)
        }
    }
}

private struct HermesReply: View {
    var message: ChatMessage
    /// Characters on screen while words are still catching up; nil shows all.
    /// Replies arrive in bursts; this lets them flow in at an even pace.
    @State private var shown: Int?

    var body: some View {
        let full = message.text
        let caughtUp = shown.map { $0 >= full.count } ?? true
        // Drafts Hermes links become cards under the reply, the mail itself.
        var seen = Set<String>()
        let linked = ChatDrafts.split(full).ids
        let drafts = message.error ? [] : (linked + (message.mail?.drafts?.map(\.id) ?? [])).filter { seen.insert($0).inserted }
        VStack(alignment: .leading, spacing: 10) {
            TimelineView(.animation(minimumInterval: 1.0 / 60, paused: caughtUp)) { ctx in
                card(caughtUp ? full : Self.balanced(String(full.prefix(shown ?? full.count))))
                    .onChange(of: ctx.date) { _, _ in advance(full) }
            }
            ForEach(drafts, id: \.self) { id in
                ChatDraftCard(id: id)
                    .transition(.opacity.combined(with: .offset(y: 8)))
            }
        }
        .animation(Motion.smooth, value: drafts)
        .onChange(of: full) { old, new in
            if shown == nil, new.count > old.count, new.hasPrefix(old) { shown = old.count }
        }
    }

    /// A fraction of what's waiting each frame, so a big burst speeds up and the
    /// end eases in. Stops on a word boundary.
    private func advance(_ full: String) {
        guard let n = shown else { return }
        let backlog = full.count - n
        guard backlog > 0 else { shown = nil; return }
        var next = min(full.count, n + max(1, Int(Double(backlog) * 0.09)))
        let chars = Array(full)
        while next < chars.count, !chars[next].isWhitespace { next += 1 }
        shown = next >= full.count ? nil : next
    }

    /// Close a bold or code span that's cut in half, so no stray asterisks flash.
    static func balanced(_ s: String) -> String {
        var t = s
        if t.components(separatedBy: "**").count % 2 == 0 { t += "**" }
        if t.filter({ $0 == "`" }).count % 2 == 1 { t += "`" }
        return t
    }

    private func card(_ text: String) -> some View {
        // No name or model row: the title already says Hermes and which model.
        VStack(alignment: .leading, spacing: 10) {
            if message.error {
                Text(message.text).font(.subheadline).foregroundStyle(Palette.t3)
            } else if case let shown = ChatDrafts.split(text).text, !shown.isEmpty {
                MarkdownText(text: shown)
            }
            if let mail = message.mail, !message.error, !message.streaming, text == message.text {
                ChatMailActions(message: message, mail: mail)
            }
            if message.streaming {
                ActivityLine(label: message.activity, hasText: !message.text.isEmpty)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .containerShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .contextMenu {
            Button("Copy", systemImage: "doc.on.doc") { LocalClipboard.copy(message.text) }
        }
    }
}

/// What Hermes is doing right now, with time on the current step. Hermes's
/// eye works alongside it and blinks as each step starts.
private struct ActivityLine: View {
    @Environment(AppStore.self) private var store
    var label: String?
    var hasText: Bool
    @State private var since = Date()
    @State private var steps = 0

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let s = Int(ctx.date.timeIntervalSince(since))
            HStack(spacing: 8) {
                HermesEye(size: 17, mood: .thinking, interactive: false, nod: steps)
                    .padding(.leading, -2)
                Text(label ?? (hasText ? "Writing" : "Thinking"))
                    .lineLimit(1)
                    .contentTransition(.opacity)
                if s >= 4 {
                    Text(s < 60 ? "\(s)s" : "\(s / 60)m \(String(format: "%02d", s % 60))s").monospacedDigit().foregroundStyle(Palette.t4)
                }
                Spacer(minLength: 8)
                // Stop lives with the reply, so the composer keeps its send button.
                Button {
                    Haptics.tap()
                    store.stopChat()
                } label: {
                    Image(systemName: "stop.fill")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(Palette.t1)
                        .frame(width: 26, height: 26)
                        .background(Palette.fill, in: Circle())
                }
                .buttonStyle(PressStyle(scale: 0.88))
                .accessibilityLabel("Stop")
            }
            .font(.footnote)
            .foregroundStyle(Palette.t3)
        }
        .onChange(of: label) { _, _ in since = .now; steps += 1 }
        .animation(.easeOut(duration: 0.15), value: label)
    }
}

/// Keep the active model visible even with the chat history buttons present.
private struct ModelMenu: View {
    @Environment(AppStore.self) private var store

    private func displayName(_ model: ChatModels.Option) -> String {
        let name = model.label
            .replacingOccurrences(of: "Hermes · ", with: "")
            .replacingOccurrences(of: " (default)", with: "")
        guard name.hasPrefix("openai/gpt-") else { return name }
        let parts = name.dropFirst("openai/gpt-".count).split(separator: "-")
        return "GPT-" + parts.enumerated().map { index, part in
            index == 0 ? String(part) : part.capitalized
        }.joined(separator: " ")
    }

    private var title: String {
        if let model = store.activeChatModel {
            let name = displayName(model)
            return name + (store.chatEffort.map { " · \($0.capitalized)" } ?? "")
        }
        if store.chatModels == nil { return store.loadingModels ? "Loading models…" : "Choose model" }
        return store.chatModel == nil ? "Choose model" : "Model unavailable"
    }

    var body: some View {
        Menu {
            if let models = store.chatModels {
                Picker("Chat model", selection: Binding(
                    get: { store.chatModel ?? "" },
                    set: { new in
                        Haptics.selection()
                        store.chatModel = new.isEmpty ? nil : new
                    }
                )) {
                    let current = models.models.first { $0.id == models.current }
                    Text(current.map { displayName($0) + " · Default" } ?? "Server default").tag("")
                    ForEach(models.models.filter { $0.id != models.current || $0.id == store.chatModel }) { model in
                        Text(displayName(model)).tag(model.id)
                    }
                }
                .pickerStyle(.inline)

                if !models.efforts.isEmpty {
                    Picker(selection: Binding(
                        get: { store.chatEffort ?? "medium" },
                        set: { new in
                            Haptics.selection()
                            store.chatEffort = new == "medium" ? nil : new
                        }
                    )) {
                        ForEach(models.efforts, id: \.self) { e in
                            Text(e.capitalized).tag(e)
                        }
                    } label: {
                        Label("Effort", systemImage: "gauge.with.dots.needle.50percent")
                        Text((store.chatEffort ?? "medium").capitalized)
                    }
                    .pickerStyle(.menu)
                }
            }
            Button {
                Task { await store.loadChatModels() }
            } label: {
                Label("Refresh models", systemImage: "arrow.clockwise")
            }.disabled(store.loadingModels)
        } label: {
            VStack(spacing: 1) {
                HStack(spacing: 5) {
                    LogiosMark(size: 15)
                    Text("Hermes").font(.headline).foregroundStyle(Palette.t1)
                    if store.source(.hermes) != nil { Dot(color: Palette.warn, size: 6) }
                }
                HStack(spacing: 4) {
                    Text(title).font(.subheadline).lineLimit(1).truncationMode(.middle)
                    Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                }.foregroundStyle(Palette.t2)
            }
            .animation(Motion.snappy, value: store.chatModel)
            .animation(Motion.snappy, value: store.chatEffort)
        }
        .accessibilityLabel("Chat model")
        .accessibilityValue(title)
        .task { await store.loadChatModels() }
    }
}

/// Earlier chats, newest first. Opening one carries on where it was; Hermes remembers it.
private struct ChatList: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.pastChats) { chat in
                    Button {
                        Haptics.selection()
                        store.openChat(chat.id)
                        dismiss()
                    } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(chat.title)
                                .font(.body)
                                .foregroundStyle(Palette.t1)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                            Spacer(minLength: 8)
                            if chat.messages.last?.streaming == true {
                                Spinner(size: 11)
                            } else {
                                Text(Fmt.mailTime(chat.at.timeIntervalSince1970 * 1000))
                                    .font(.subheadline)
                                    .monospacedDigit()
                                    .foregroundStyle(Palette.t3)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .swipeActions {
                        Button("Delete", role: .destructive) { store.deleteChat(chat.id) }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .navigationTitle("Chats")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }
}
