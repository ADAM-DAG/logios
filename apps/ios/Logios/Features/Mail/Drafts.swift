import SwiftUI

/// Mail > Drafts: every reply and new mail waiting in Logios, Hermes's and his
/// own, newest first. Tap to read, change and send; swipe to delete.
struct DraftsList: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        let list = store.visibleDrafts
        Group {
            if list.isEmpty {
                VStack(spacing: 0) {
                    trustNote
                    EmptyMail(text: "Nothing waiting to send.")
                }
            } else {
                List {
                    trustNote.listRowBackground(Palette.bg).listRowSeparator(.hidden)
                    ForEach(list) { d in
                        let reviewed = store.review(d)
                        let actionable = !d.needsMac && store.conflictingEdit(d) == nil
                        Button { open(d) } label: { DraftRow(draft: d) }
                            .buttonStyle(.plain)
                            .listRowBackground(Palette.bg)
                            .listRowSeparatorTint(Palette.line)
                            .listRowInsets(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16))
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                if actionable {
                                    Button(role: .destructive) { Task { await store.act(on: reviewed, .delete) } } label: { Label("Delete", systemImage: "trash") }
                                        .tint(Palette.bad)
                                }
                            }
                            .peek(press: .row(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16)), open: { [store] in store.composing = .draft(d.id) }, actions: { [store, openURL] in
                                if !actionable { return [] }
                                var actions = [
                                    PeekAction(title: "Send", icon: "arrow.up.circle") { Task { await store.act(on: reviewed, .send) } },
                                ]
                                if let url = d.url.flatMap(URL.init(string:)) {
                                    actions.append(PeekAction(title: "Open in Logios", icon: "arrow.up.forward.app") { openURL(url) })
                                }
                                actions.append(PeekAction(title: "Delete draft", icon: "trash", destructive: true) { Task { await store.act(on: reviewed, .delete) } })
                                return actions
                            }) {
                                DraftPreview(draft: d, text: reviewed.text)
                            }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
                .animation(Motion.smooth, value: list.map(\.id))
            }
        }
        .task {
            await store.refreshDrafts()
            await store.registerDraftKey()
        }
    }

    private func open(_ d: MailDraft) {
        Haptics.tap()
        store.composing = .draft(d.id)
    }

    /// Only when Logios has said no: sending needs this phone's key trusted there.
    @ViewBuilder
    private var trustNote: some View {
        if store.draftKeyTrusted == false {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: "lock").foregroundStyle(Palette.warn)
                Text("This iPhone can't send yet. Logios has to trust its key (\(DraftKey.id ?? "?")).")
                    .foregroundStyle(Palette.t2)
                    .textSelection(.enabled)
            }
            .font(.footnote)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// A draft in the list, laid out like a mail: who it goes to, the subject, the start of the text.
private struct DraftRow: View {
    @Environment(AppStore.self) private var store
    var draft: MailDraft

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            SenderAvatar(name: draft.recipient, address: draft.to, square: draft.service == true, size: 40)
                .padding(.top, 2)
            text.alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        }
        .contentShape(Rectangle())
    }

    private var text: some View {
        let edited = store.isEdited(draft)
        return VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(draft.recipient)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.t1)
                    .lineLimit(1)
                Spacer(minLength: 6)
                if draft.hasFiles {
                    Image(systemName: "paperclip").font(.caption).foregroundStyle(Palette.t3)
                }
                if let p = draft.project {
                    Text(p).font(.caption).foregroundStyle(Palette.t3)
                }
                Text(Fmt.mailTime(draft.at)).font(.caption).monospacedDigit().foregroundStyle(Palette.t3)
            }
            Text(draft.shownSubject)
                .font(.subheadline)
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
            Text(store.draftText(draft).replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression))
                .font(.footnote)
                .foregroundStyle(Palette.t3)
                .lineLimit(2)
            if store.conflictingEdit(draft) != nil {
                Label("Draft changed · Review edits", systemImage: "exclamationmark.triangle")
                    .font(.caption).foregroundStyle(Palette.warn)
            } else if store.revisingDrafts.contains(draft.id) || edited || draft.byHermes {
                HStack(spacing: 6) {
                    if store.revisingDrafts.contains(draft.id) {
                        Spinner(size: 10)
                        Text("Hermes is rewriting")
                    } else if edited {
                        Image(systemName: "pencil").font(.caption2.weight(.semibold))
                        Text("Changes not saved")
                    } else {
                        LogiosMark(size: 11, color: Palette.t2)
                        Text("Hermes drafted")
                    }
                }
                .font(.caption)
                .foregroundStyle(Palette.t2)
                .padding(.top, 2)
            }
        }
        .padding(.vertical, 2)
    }
}

/// What a long press on a draft lifts out: the whole mail as it will go.
/// Hosted outside the app's environment, so it gets plain data.
private struct DraftPreview: View {
    var draft: MailDraft
    var text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                SenderAvatar(name: draft.recipient, address: draft.to, square: draft.service == true, size: 38)
                VStack(alignment: .leading, spacing: 1) {
                    Text(draft.recipient).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.t1).lineLimit(1)
                    Text(draft.to).font(.footnote).foregroundStyle(Palette.t3).lineLimit(1)
                }
                Spacer(minLength: 8)
                Text(Fmt.mailTime(draft.at)).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
            }
            .padding(.bottom, 14)
            Text(draft.shownSubject)
                .font(.title3.weight(.semibold))
                .foregroundStyle(Palette.t1)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
            Text(text)
                .font(.subheadline)
                .lineSpacing(3)
                .foregroundStyle(Palette.t2)
                .lineLimit(12)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 14)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card)
    }
}
