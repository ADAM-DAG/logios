import SwiftUI

struct NewMessageView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var message = NewMail()
    @State private var server = Shared.server
    @State private var working = false
    @State private var loading = false
    @State private var confirmClose = false
    @State private var confirmSend = false
    @State private var sending = false
    @State private var failure: String?
    @FocusState private var focus: Field?
    private enum Field { case to, subject, body }

    private var sender: Inbox.Box? { store.inbox.boxes.first { $0.id == message.account } }
    private var canSend: Bool { sender?.sending == true && store.draftKeyTrusted != false }
    private var ready: Bool { sender != nil && message.normalized.problem == nil && !working }

    var body: some View {
        NavigationStack {
            Group {
                if store.inbox.boxes.isEmpty {
                    if loading {
                        ProgressView("Loading inboxes…")
                    } else {
                        ContentUnavailableView {
                            Label("No inbox available", systemImage: "tray")
                        } description: {
                            Text("Check your connection or add an inbox in Logios on your Mac.")
                        } actions: {
                            Button("Try again") { Task { await load() } }
                        }
                    }
                } else {
                    editor
                }
            }
            .navigationTitle("New Message")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { controls }
            .disabled(working)
            .alert(sending ? "Message not sent" : "Couldn’t save draft", isPresented: Binding(
                get: { failure != nil }, set: { if !$0 { failure = nil } }
            )) {
                Button("OK") { failure = nil }
            } message: { Text(failure ?? "") }
        }
        .presentationBackground(Palette.bg)
        .interactiveDismissDisabled(working || message.hasChanges)
        .task { await load() }
    }

    private func load() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        if store.inbox.boxes.isEmpty { await store.loadInbox() }
        guard !Task.isCancelled else { return }
        if message.account.isEmpty {
            message.account = store.inbox.sender(for: store.inboxFilter)?.id ?? ""
        }
        if !store.inbox.boxes.isEmpty { focus = .to }
        if store.draftKeyTrusted == false { await store.registerDraftKey() }
    }

    private var editor: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Text("From").foregroundStyle(Palette.t2)
                    Menu {
                        Picker("From", selection: $message.account) {
                            ForEach(store.inbox.boxes) { box in
                                Text(box.user + (box.sending == false ? " · Drafts only" : "")).tag(box.id)
                            }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Text(sender?.user ?? "Choose inbox").lineLimit(1).truncationMode(.middle)
                            Image(systemName: "chevron.down").font(.caption.weight(.medium)).foregroundStyle(Palette.t2)
                        }.foregroundStyle(Palette.t1)
                    }
                    .accessibilityLabel("From")
                    .accessibilityValue(sender?.user ?? "Choose inbox")
                }.frame(minHeight: 48)
                Hairline()
                HStack(spacing: 10) {
                    Text("To").foregroundStyle(Palette.t2)
                    TextField("Email address", text: $message.to)
                        .accessibilityLabel("To")
                        .keyboardType(.emailAddress).textContentType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .focused($focus, equals: .to).submitLabel(.next)
                        .onSubmit { focus = .subject }
                }.frame(minHeight: 48)
                Hairline()
                TextField("Subject", text: $message.subject)
                    .focused($focus, equals: .subject).submitLabel(.next)
                    .onSubmit { focus = .body }.frame(minHeight: 48)
                Hairline()
                if !canSend {
                    Text(sender?.sending == true
                         ? "Save a draft here. Trust this iPhone’s key on the server to send."
                         : "This inbox can save drafts. Choose an outgoing account to send.")
                        .font(.footnote).foregroundStyle(Palette.t2).padding(.top, 12)
                }
                if let issue = message.normalized.fieldIssue, focus != .to {
                    Text(issue).font(.footnote).foregroundStyle(Palette.warn).padding(.top, 10)
                }
                TextField("Write a message", text: $message.text, axis: .vertical)
                    .lineSpacing(4).focused($focus, equals: .body)
                    .padding(.top, 18)
                    .frame(maxWidth: .infinity, minHeight: 260, alignment: .topLeading)
                    .contentShape(Rectangle()).onTapGesture { focus = .body }
            }
            .foregroundStyle(Palette.t1).padding(.horizontal, 18)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    @ToolbarContentBuilder
    private var controls: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Close", systemImage: "xmark") {
                focus = nil
                if message.hasChanges { confirmClose = true } else { dismiss() }
            }
            .disabled(working)
            .confirmationDialog("Keep this message?", isPresented: $confirmClose, titleVisibility: .visible) {
                if ready { Button("Save draft") { submit(sending: false) } }
                Button("Discard message", role: .destructive) { dismiss() }
                Button("Keep editing", role: .cancel) {}
            }
        }
        if !store.inbox.boxes.isEmpty {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Save draft", systemImage: "doc.badge.plus") { submit(sending: false) }
                    .disabled(!ready)
            }
            ToolbarItem(placement: .confirmationAction) {
                Button {
                    focus = nil
                    confirmSend = true
                } label: {
                    if working { Spinner(size: 12, color: .black) }
                    else { Image(systemName: "arrow.up").fontWeight(.bold) }
                }
                .buttonStyle(.borderedProminent).tint(.white).foregroundStyle(.black)
                .accessibilityLabel("Send")
                .disabled(!canSend || !ready)
                .confirmationDialog("Send to \(message.normalized.to)?", isPresented: $confirmSend, titleVisibility: .visible) {
                    Button("Send") { submit(sending: true) }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("From \(sender?.user ?? "")\n\(message.normalized.subject.isEmpty ? "(No subject)" : message.subject)")
                }
            }
        }
    }

    private func submit(sending: Bool) {
        guard ready, let sender, !sending || canSend else { return }
        focus = nil
        self.sending = sending
        let reviewed = message.normalized
        working = true
        Task {
            defer { working = false }
            do {
                try await store.compose(reviewed, from: sender, sending: sending, server: server)
                dismiss()
            } catch {
                Haptics.error()
                failure = error.localizedDescription
            }
        }
    }
}
