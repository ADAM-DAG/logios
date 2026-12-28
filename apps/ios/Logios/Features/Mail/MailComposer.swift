import SwiftUI

/// The mail in a compose sheet, like Mail's: who it goes to, the subject, the
/// text, and Hermes underneath to write or rework it. Send goes through Logios
/// (signed on this phone, with a few seconds to undo); closing with changes
/// asks whether to keep them as a draft.
///
/// Open on a conversation with no draft yet (`.reply`): the text lives on the
/// mail until it is saved or sent. Open on a draft Logios has (`.draft`):
/// changes stay here until saved, sent or thrown away.
struct MailComposer: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var target: ComposeTarget

    @State private var instruction = ""
    @State private var confirmClose = false
    @State private var confirmDiscard = false
    @State private var working = false
    /// The conversation's messages when the app's lists don't have it (an older or handled one).
    @State private var fetched: [MailMessage]?
    @FocusState private var focus: Field?
    private enum Field { case body, instruction }

    private static let suggestions = ["Shorter", "Warmer", "More formal"]

    /// The draft in Logios, once there is one (a reply saved meanwhile becomes one).
    private var draft: MailDraft? {
        switch target {
        case .draft(let id): store.draft(id)
        case .reply(let id): store.draft(forMail: id)
        }
    }

    /// The conversation it answers, when the app has it.
    private var mail: Mail? {
        switch target {
        case .reply(let id): store.mail(id)
        case .draft: draft.flatMap { $0.kind == .reply ? $0.conversation.flatMap(store.mail) : nil }
        }
    }

    private var text: String {
        if let draft { return store.draftText(draft) }
        return mail?.draft ?? ""
    }

    private var conflict: DraftReview? { draft.flatMap(store.conflictingEdit) }

    private var hermesBusy: Bool {
        if let draft { return store.revisingDrafts.contains(draft.id) }
        return mail?.drafting == true
    }

    private var isEmpty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    /// Something here that Logios doesn't have yet.
    private var unsaved: Bool {
        if let draft { return store.isEdited(draft) }
        return !isEmpty && mail?.draftSaved != true
    }

    var body: some View {
        NavigationStack {
            if draft != nil || mail != nil {
                content
            } else {
                EmptyMail(text: "This draft is gone.")
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close", systemImage: "xmark") { dismiss() }
                        }
                    }
            }
        }
        .presentationBackground(Palette.bg)
        .interactiveDismissDisabled(unsaved)
    }

    private var content: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                field("To:", draft?.to ?? mail?.address ?? "")
                Hairline()
                if let cc = draft?.cc?.addresses, !cc.isEmpty {
                    field("Cc:", cc.joined(separator: ", "))
                    Hairline()
                }
                if let bcc = draft?.bcc?.addresses, !bcc.isEmpty {
                    field("Bcc:", bcc.joined(separator: ", "))
                    Hairline()
                }
                if let from = draft?.from ?? draft?.mailbox {
                    field("From:", from)
                    Hairline()
                }
                field("Subject:", draft?.shownSubject ?? Self.reSubject(mail?.subject ?? ""), clip: draft?.hasFiles == true)
                Hairline()
                if let conflict {
                    VStack(alignment: .leading, spacing: 12) {
                        Label("This draft changed elsewhere.", systemImage: "exclamationmark.triangle")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Palette.warn)
                        Text("Latest draft").font(.footnote.weight(.semibold)).foregroundStyle(Palette.t2)
                        Text(text).textSelection(.enabled)
                        Hairline()
                        Text("Your edits for \(conflict.draft.to)").font(.footnote.weight(.semibold)).foregroundStyle(Palette.t2)
                        Text(conflict.text).textSelection(.enabled)
                        Text("Copy anything you want to keep before discarding your earlier edits.")
                            .font(.footnote).foregroundStyle(Palette.t2)
                        Button("Discard earlier edits", role: .destructive) { confirmDiscard = true }
                            .confirmationDialog("Discard your earlier edits?", isPresented: $confirmDiscard, titleVisibility: .visible) {
                                Button("Discard edits", role: .destructive) { store.discardDraftEdits(conflict) }
                            }
                    }
                    .padding(16)
                } else if draft?.needsMac == true {
                    Text("Review and send this draft on your Mac.")
                        .font(.footnote).foregroundStyle(Palette.t2).padding(16)
                    Text(text).textSelection(.enabled).padding(.horizontal, 16)
                } else {
                    editor
                }
                if let quoted = quoted {
                    QuotedMessage(message: quoted, fallbackSender: mail?.from ?? "")
                        .padding(.horizontal, 16)
                        .padding(.bottom, 24)
                }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle(draft?.kind == .new ? "New Message" : "Reply")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .safeAreaInset(edge: .bottom, spacing: 0) { if draft?.needsMac != true && conflict == nil { hermes } }
        .animation(Motion.smooth, value: hermesBusy)
        .task {
            if let m = mail {
                await store.loadMail(m.id)
            } else if let d = draft, d.kind == .reply, let conversation = d.conversation {
                fetched = try? await store.api.mail(conversation).messages
            }
        }
        .onAppear {
            if isEmpty && !hermesBusy { focus = .body }
        }
    }

    private var editor: some View {
        ZStack(alignment: .topLeading) {
            TextField(hermesBusy ? "" : (draft?.kind == .new ? "Write a message" : "Write your reply"), text: Binding(get: { text }, set: setText), axis: .vertical)
                .font(.body)
                .lineSpacing(4)
                .foregroundStyle(Palette.t1)
                .focused($focus, equals: .body)
                .disabled(hermesBusy || working)
                .opacity(hermesBusy ? 0.35 : 1)
            if hermesBusy {
                HStack(spacing: 8) {
                    Spinner(size: 12)
                    Text(isEmpty ? "Hermes is writing" : "Hermes is rewriting")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.t2)
                }
                .transition(.opacity)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 240, alignment: .topLeading)
        .contentShape(Rectangle())
        .onTapGesture { if !hermesBusy { focus = .body } }
    }

    private func setText(_ value: String) {
        if let draft {
            store.editDraft(draft, value)
        } else if let mail {
            store.updateDraft(mail.id, value)
        }
    }

    /// The message being answered, under the reply as Mail quotes it.
    private var quoted: MailMessage? {
        guard draft?.kind != .new, let messages = mail?.messages ?? fetched else { return nil }
        return messages.last { $0.kind == .incoming }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Close", systemImage: "xmark") {
                if unsaved && !hermesBusy { focus = nil; confirmClose = true } else { dismiss() }
            }
            .confirmationDialog(draft == nil ? "Keep this reply?" : "Keep your changes?", isPresented: $confirmClose, titleVisibility: .visible) {
                Button(draft == nil ? "Save draft" : "Save changes") { save() }
                Button(draft == nil ? "Delete draft" : "Discard changes", role: .destructive) { discard() }
            }
        }
        if draft?.needsMac != true && conflict == nil {
            let reviewed = draft.map(store.review)
            let reply = mail
            ToolbarItem(placement: .confirmationAction) {
                Button(action: { send(reviewed, reply: reply) }) {
                    if working {
                        Spinner(size: 12, color: .black)
                    } else {
                        Image(systemName: "arrow.up").fontWeight(.bold)
                    }
                }
                .buttonStyle(.borderedProminent)
                .tint(.white)
                .foregroundStyle(.black)
                .disabled(isEmpty || hermesBusy || working)
                .accessibilityLabel("Send")
            }
        }
    }

    private func send(_ reviewed: DraftReview?, reply: Mail?) {
        focus = nil
        guard !working else { return }
        working = true
        Task {
            defer { working = false }
            if let reviewed {
                if await store.act(on: reviewed, .send) { dismiss() }
            } else if let reply, await store.sendReply(reply) {
                dismiss()
            }
        }
    }

    private func save() {
        if let draft {
            let reviewed = store.review(draft)
            working = true
            Task {
                let ok = await store.saveDraftEdits(reviewed)
                working = false
                if ok { store.show("Draft saved"); dismiss() }
            }
        } else if let mail {
            working = true
            Task {
                let saved = await store.saveDraft(mail.id)
                working = false
                if saved != nil { dismiss() }
            }
        }
    }

    private func discard() {
        if let draft {
            store.discardDraftEdits(store.review(draft))
        } else if let mail {
            store.discardDraft(mail.id)
        }
        dismiss()
    }

    private func field(_ label: String, _ value: String, clip: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(label).foregroundStyle(Palette.t3)
            Text(value).foregroundStyle(Palette.t1).lineLimit(1).truncationMode(.middle)
            Spacer(minLength: 0)
            if clip {
                Image(systemName: "paperclip").foregroundStyle(Palette.t3).accessibilityLabel("Has attachments")
            }
        }
        .font(.subheadline)
        .padding(.horizontal, 16)
        .frame(minHeight: 46)
    }

    // MARK: Hermes

    /// Hermes under the text: write it, or say what to change.
    private var hermes: some View {
        VStack(alignment: .leading, spacing: 10) {
            if isEmpty && !hermesBusy && draft == nil {
                LButton(kind: .soft, disabled: working) {
                    focus = nil
                    if let mail { Task { await store.draftWithHermes(mail.id) } }
                } label: {
                    LogiosMark(size: 14, color: Palette.t1)
                    Text("Draft with Hermes")
                }
                .transition(.opacity)
            } else if !hermesBusy {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(Self.suggestions, id: \.self) { s in
                            LButton(kind: .soft, disabled: working) { ask(s) } label: { Text(s) }
                        }
                    }
                }
                .scrollClipDisabled()
                .transition(.opacity)
            }
            HStack(spacing: 10) {
                LogiosMark(size: 15, color: Palette.t3)
                TextField(isEmpty ? "Tell Hermes what to write" : "Tell Hermes what to change", text: $instruction)
                    .font(.subheadline)
                    .focused($focus, equals: .instruction)
                    .submitLabel(.send)
                    .onSubmit { ask(instruction) }
                    .disabled(hermesBusy || working)
                let ready = !instruction.trimmingCharacters(in: .whitespaces).isEmpty && !hermesBusy
                Button { ask(instruction) } label: {
                    Image(systemName: "arrow.up")
                        .font(.footnote.weight(.bold))
                        .foregroundStyle(ready ? .black : Palette.t4)
                        .frame(width: 30, height: 30)
                        .background(ready ? .white : Palette.fill, in: Circle())
                }
                .buttonStyle(PressStyle())
                .disabled(!ready)
                .accessibilityLabel("Ask Hermes")
            }
            .padding(.leading, 14).padding(.trailing, 6)
            .frame(height: 44)
            .background(Palette.card, in: Capsule())
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 10)
        .background(Palette.bg)
    }

    private func ask(_ said: String) {
        let t = said.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        instruction = ""
        focus = nil
        if let draft {
            let reviewed = store.review(draft)
            Task { await store.reviseDraft(reviewed, instruction: t) }
        } else if let mail {
            Task { await store.draftWithHermes(mail.id, instruction: t) }
        }
    }

    /// "Re: " once, however many replies deep.
    static func reSubject(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespaces)
        if t.isEmpty { return "Re:" }
        return t.range(of: #"^(re|aw|antw)\s*:"#, options: [.regularExpression, .caseInsensitive]) != nil ? t : "Re: \(t)"
    }
}

/// The message a reply answers, quoted under it in grey with Mail's bar.
private struct QuotedMessage: View {
    var message: MailMessage
    var fallbackSender: String

    var body: some View {
        let who = message.sender.isEmpty ? fallbackSender : message.sender
        let text = QuoteSplit(message.text).main
        VStack(alignment: .leading, spacing: 6) {
            Text("\(who), \(Fmt.mailTime(message.at))")
                .font(.footnote.weight(.medium))
                .foregroundStyle(Palette.t3)
            Text(text)
                .font(.subheadline)
                .lineSpacing(3)
                .foregroundStyle(Palette.t3)
                .lineLimit(12)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.leading, 12)
        .overlay(alignment: .leading) { Capsule().fill(Palette.line2).frame(width: 2) }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
