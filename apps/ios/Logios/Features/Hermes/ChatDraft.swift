import SwiftUI

/// Drafts Hermes made, shown in the chat as the mail itself: who it goes to,
/// the subject, and the text, which he can change right here and send.
/// Hermes links a draft as `logios://draft/<id>`; the link becomes this card.
enum ChatDrafts {
    private static let link = #"\[[^\]\n]*\]\(logios://draft/(\d+)\)|<?logios://draft/(\d+)>?"#
    /// A link still coming in while the reply streams.
    private static let partial = #"\[[^\]\n]*(\]\([^)\n]*)?$"#

    private static let linkRe = try! NSRegularExpression(pattern: link)

    /// The reply without its draft links, and the drafts they point at, in order.
    static func split(_ text: String) -> (text: String, ids: [String]) {
        var ids: [String] = []
        var out = text
        if text.contains("logios://draft") {
            let all = NSRange(text.startIndex..., in: text)
            for m in linkRe.matches(in: text, range: all) {
                for g in 1...2 {
                    if let r = Range(m.range(at: g), in: text), !ids.contains(String(text[r])) { ids.append(String(text[r])) }
                }
            }
            out = linkRe.stringByReplacingMatches(in: text, range: all, withTemplate: "")
        }
        if let r = out.range(of: partial, options: .regularExpression) {
            let tail = out[r]
            if tail.contains("logios") || tail.hasPrefix("[Open") || tail.hasSuffix("](") { out.removeSubrange(r) }
        }
        guard out != text else { return (text, ids) }
        // Lines left empty by a removed link (a bullet, a colon line) go too.
        let lines = out.components(separatedBy: "\n").filter { line in
            let t = line.trimmingCharacters(in: .whitespaces)
            return !(t == "-" || t == "*" || t == "•" || t == "→")
        }
        return (lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines), ids)
    }
}

struct ChatDraftCard: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    var id: String
    @FocusState private var editing: Bool

    var body: some View {
        Group {
            if let d = store.draft(id) {
                if let exit = store.leavingDrafts[id] {
                    leaving(d, exit)
                } else if store.conflictingEdit(d) != nil {
                    Button("Review changed draft · " + d.shownSubject) { store.composing = .draft(d.id) }
                        .padding(16)
                } else if d.needsMac {
                    Button("Review on Mac · " + d.shownSubject) { store.composing = .draft(d.id) }
                        .padding(16)
                } else {
                    live(d)
                }
            } else if let fate = store.draftFates[id] {
                done(fate)
            } else {
                loading
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .containerShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        .animation(Motion.smooth, value: state)
        .task(id: state) {
            if state == "loading" { await store.loadDraft(id) }
        }
    }

    /// Which of the four faces is up, for the animation and for loading.
    private var state: String {
        if store.draft(id) != nil { return store.leavingDrafts[id] == nil ? "live" : "leaving" }
        return store.draftFates[id] == nil ? "loading" : "done"
    }

    // MARK: Live

    private func live(_ d: MailDraft) -> some View {
        let revising = store.revisingDrafts.contains(d.id)
        let edited = store.isEdited(d)
        return VStack(alignment: .leading, spacing: 0) {
            header(d)
                .padding(.bottom, 14)
            field("To", d.to)
            if let cc = d.cc?.addresses, !cc.isEmpty {
                field("Cc", cc.joined(separator: ", "))
            }
            if let from = d.from ?? d.mailbox {
                field("From", from)
            }
            Text(d.shownSubject)
                .font(.body.weight(.semibold))
                .foregroundStyle(Palette.t1)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 10)
                .padding(.bottom, 12)
            Hairline()
            ZStack(alignment: .topLeading) {
                TextField("Write the mail", text: Binding(get: { store.draftText(d) }, set: { store.editDraft(d, $0) }), axis: .vertical)
                    .font(.body)
                    .lineSpacing(4)
                    .foregroundStyle(Palette.t1)
                    .focused($editing)
                    .disabled(revising || store.savingDraft == d.id)
                    .opacity(revising ? 0.35 : 1)
                if revising {
                    HStack(spacing: 8) {
                        Spinner(size: 12)
                        Text("Hermes is rewriting").font(.subheadline.weight(.medium)).foregroundStyle(Palette.t2)
                    }
                    .transition(.opacity)
                }
            }
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { if !revising { editing = true } }
            footer(d, edited: edited, revising: revising)
        }
        .padding(18)
        .animation(Motion.smooth, value: edited)
        .animation(Motion.smooth, value: revising)
    }

    private func header(_ d: MailDraft) -> some View {
        let reviewed = store.review(d)
        return HStack(spacing: 8) {
            if d.byHermes {
                LogiosMark(size: 13, color: Palette.t2)
            } else {
                Image(systemName: d.kind == .new ? "square.and.pencil" : "arrowshape.turn.up.left")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Palette.t2)
            }
            Text(d.kind == .new ? "New mail" : "Reply")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Palette.t1)
            if let p = d.project {
                Text(p).font(.footnote).foregroundStyle(Palette.t3)
            }
            Spacer(minLength: 8)
            Menu {
                Button("Open full screen", systemImage: "arrow.up.left.and.arrow.down.right") {
                    editing = false
                    store.composing = .draft(d.id)
                }
                if let url = d.url.flatMap(URL.init(string:)) {
                    Button("Open in Logios", systemImage: "arrow.up.forward.app") { openURL(url) }
                }
                Button("Delete draft", systemImage: "trash", role: .destructive) {
                    editing = false
                    Task { await store.act(on: reviewed, .delete) }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.t2)
                    .frame(width: 32, height: 32)
                    .background(Palette.fill, in: Circle())
                    .contentShape(Circle())
            }
            .accessibilityLabel("More")
        }
    }

    private func field(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(label)
                .foregroundStyle(Palette.t3)
                .frame(width: 40, alignment: .leading)
            Text(value)
                .foregroundStyle(Palette.t2)
                .lineLimit(1)
                .truncationMode(.middle)
                .textSelection(.enabled)
        }
        .font(.subheadline)
        .padding(.vertical, 2)
    }

    private func footer(_ d: MailDraft, edited: Bool, revising: Bool) -> some View {
        let reviewed = store.review(d)
        let empty = reviewed.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return HStack(spacing: 10) {
            if edited && !revising {
                LButton(kind: .ghost, action: { store.discardDraftEdits(reviewed); editing = false }) {
                    Text("Undo changes")
                }
                .transition(.opacity)
            }
            Spacer(minLength: 0)
            if edited && !revising {
                LButton(kind: .soft, action: { editing = false; Task { await store.saveDraftEdits(reviewed) } }) {
                    Text("Save")
                }
                .transition(.opacity)
            }
            LButton(kind: .solid, disabled: empty || revising, action: { editing = false; Task { await store.act(on: reviewed, .send) } }) {
                Image(systemName: "arrow.up").fontWeight(.bold)
                Text("Send")
            }
        }
        .disabled(store.savingDraft == d.id)
    }

    // MARK: Leaving, done, loading

    private func leaving(_ d: MailDraft, _ exit: DraftExit) -> some View {
        HStack(spacing: 10) {
            Spinner(size: 12)
            VStack(alignment: .leading, spacing: 2) {
                Text(exit == .send ? "Sending to \(d.recipient)" : "Deleting draft")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.t1)
                Text(d.shownSubject).font(.footnote).foregroundStyle(Palette.t3).lineLimit(1)
            }
        }
        .padding(18)
    }

    private func done(_ fate: DraftFate) -> some View {
        HStack(spacing: 10) {
            switch fate {
            case .sent(let to):
                Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.ok)
                Text(to.isEmpty ? "Sent" : "Sent to \(to)").foregroundStyle(Palette.t1)
            case .deleted:
                Image(systemName: "trash").foregroundStyle(Palette.t3)
                Text("Draft deleted").foregroundStyle(Palette.t2)
            }
        }
        .font(.subheadline.weight(.semibold))
        .padding(18)
    }

    private var loading: some View {
        HStack(spacing: 10) {
            Spinner(size: 12)
            Text("Loading the draft").font(.subheadline).foregroundStyle(Palette.t3)
        }
        .padding(18)
    }
}
