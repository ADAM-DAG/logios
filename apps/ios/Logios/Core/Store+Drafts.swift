import SwiftUI
import UIKit

/// What the composer is open on: a conversation with no draft in Logios yet
/// (its text lives on the mail, as before), or a draft Logios has.
enum ComposeTarget: Hashable, Identifiable {
    case reply(String)
    case draft(String)

    var id: String {
        switch self {
        case .reply(let id): "reply-\(id)"
        case .draft(let id): "draft-\(id)"
        }
    }
}

enum DraftExit { case send, delete }

/// A draft that isn't one any more: sent (to whom) or deleted.
enum DraftFate: Hashable {
    case sent(String)
    case deleted
}

/// Drafts: Hermes writes them in Logios, he reads, edits and sends them here.
/// Every change to a draft in Logios is signed with this phone's key
/// (`DraftKey`); Logios does nothing with a draft that changed since he saw it.
extension AppStore {
    /// How long Undo stays on the toast before a draft is really sent or deleted.
    static let draftUndoSeconds = 5.0

    var visibleDrafts: [MailDraft] {
        drafts.filter { leavingDrafts[$0.id] == nil }.sorted { $0.at > $1.at }
    }

    func draft(_ id: String) -> MailDraft? { drafts.first { $0.id == id } }

    /// The reply waiting in Logios for this conversation, if there is one.
    func draft(forMail id: String) -> MailDraft? {
        drafts.first { $0.kind == .reply && $0.conversation == id && leavingDrafts[$0.id] == nil }
    }

    func conflictingEdit(_ d: MailDraft) -> DraftReview? {
        guard let edit = draftEdits[d.id], edit.draft != d else { return nil }
        return edit
    }

    func draftText(_ d: MailDraft) -> String {
        guard let edit = draftEdits[d.id], edit.draft == d else { return d.text }
        return edit.text
    }

    func review(_ d: MailDraft) -> DraftReview { DraftReview(draft: d, text: draftText(d)) }

    func isEdited(_ d: MailDraft) -> Bool {
        guard let edit = draftEdits[d.id], edit.draft == d else { return false }
        return edit.text.trimmingCharacters(in: .whitespacesAndNewlines) != d.text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func editDraft(_ d: MailDraft, _ text: String) {
        guard draft(d.id) == d, conflictingEdit(d) == nil, leavingDrafts[d.id] == nil,
              savingDraft != d.id, !revisingDrafts.contains(d.id) else { return }
        draftEdits[d.id] = text == d.text ? nil : DraftReview(draft: d, text: text)
    }

    func discardDraftEdits(_ edit: DraftReview) {
        if draftEdits[edit.draft.id] == edit { draftEdits[edit.draft.id] = nil }
    }

    private func current(_ reviewed: DraftReview) -> Bool {
        let d = reviewed.draft
        return draft(d.id) == d && conflictingEdit(d) == nil && review(d) == reviewed &&
            leavingDrafts[d.id] == nil && savingDraft != d.id && !revisingDrafts.contains(d.id)
    }

    func applyDrafts(_ list: [MailDraft]) {
        let now = Date()
        goneDrafts = goneDrafts.filter { now.timeIntervalSince($0.value) < 90 }
        fetchedDrafts = fetchedDrafts.filter { now.timeIntervalSince($0.value) < 30 }
        var next = list.filter { goneDrafts[$0.id] == nil }
        let listed = Set(next.map(\.id))
        next += drafts.filter { fetchedDrafts[$0.id] != nil && goneDrafts[$0.id] == nil && !listed.contains($0.id) }
        drafts = next
        // Edits of drafts that are gone (sent or deleted in Logios) go with them.
        let ids = Set(drafts.map(\.id))
        for id in draftEdits.keys where !ids.contains(id) { draftEdits[id] = nil }
    }

    func refreshDrafts() async {
        guard let list = try? await api.drafts() else { return }
        applyDrafts(list)
    }

    /// Offers this phone's key to the board, which says whether Logios trusts it.
    func registerDraftKey() async {
        guard let key = DraftKey.publicKey else { return }
        if let trusted = try? await api.registerDraftKey(key) {
            draftKeyTrusted = trusted
        }
    }

    private func sign(_ action: String, _ d: MailDraft, body: String?) throws -> DraftKey.Signed {
        try DraftKey.sign(action, draft: d.id, base: d.base, body: body)
    }

    /// Saves his changes to the draft in Logios. False when Logios refused.
    @discardableResult
    func saveDraftEdits(_ reviewed: DraftReview) async -> Bool {
        let d = reviewed.draft
        guard current(reviewed), !d.needsMac, savingDraft == nil else {
            show("Check the latest draft before saving.")
            return false
        }
        guard isEdited(d) else { return true }
        let text = reviewed.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return false }
        savingDraft = d.id
        defer { savingDraft = nil }
        do {
            guard let saved = try await api.draftAction(d.id, sign("update", d, body: text)),
                  api.pairing.current, reviewed.acceptsUpdate(saved), draftEdits[d.id] == reviewed,
                  let i = drafts.firstIndex(where: { $0.id == d.id }), drafts[i] == d || drafts[i] == saved else {
                show("Couldn’t confirm the update. Review the latest draft.")
                await refreshDrafts()
                return false
            }
            drafts[i] = saved
            draftEdits[d.id] = nil
            Haptics.success()
            return true
        } catch {
            Haptics.error()
            show("Draft not saved: \(error.localizedDescription)")
            await refreshDrafts()
            return false
        }
    }

    /// Hermes rewrites the draft as told. The result is his to keep or change; it isn't saved until he does.
    func reviseDraft(_ reviewed: DraftReview, instruction: String?) async {
        let d = reviewed.draft
        let id = d.id
        guard live, current(reviewed), !d.needsMac else { return }
        Haptics.tap()
        revisingDrafts.insert(id)
        defer { revisingDrafts.remove(id) }
        do {
            let text = try await api.reviseDraft(id, instruction: instruction, current: reviewed.text)
            guard !Task.isCancelled, api.pairing.current, draft(id) == d, review(d) == reviewed else {
                show("The draft changed. Hermes’s rewrite wasn’t applied.")
                return
            }
            draftEdits[id] = text == d.text ? nil : DraftReview(draft: d, text: text)
            Haptics.success()
        } catch {
            Haptics.error()
            show("Hermes couldn't rewrite it: \(error.localizedDescription)")
        }
    }

    /// Creating a draft never submits it. Only queue the exact message reviewed
    /// on this phone, with its fresh revision, through the usual signed Undo path.
    func compose(_ message: NewMail, from box: Inbox.Box, sending: Bool, server: URL) async throws {
        guard message.problem == nil, box.id == message.account, server == Shared.server,
              inbox.boxes.contains(where: { $0.id == box.id && $0.user == box.user }) else {
            throw API.Failure(message: "Check the selected inbox and try again.")
        }
        if sending {
            guard box.sending == true, let key = DraftKey.publicKey else {
                throw API.Failure(message: "Sending isn’t available. You can still save a draft.")
            }
            draftKeyTrusted = try await api.registerDraftKey(key)
            guard draftKeyTrusted == true else {
                throw API.Failure(message: "Trust this iPhone’s key on the server to send. You can still save a draft.")
            }
        }
        guard server == Shared.server else { throw API.Failure(message: "Server changed. Reopen Mail.") }
        let saved = try await api.createDraft(message)
        guard server == Shared.server, message.matches(saved, from: box.user),
              leavingDrafts[saved.id] == nil, draftEdits[saved.id] == nil else {
            throw API.Failure(message: "Nothing sent. Check the saved message in Drafts before trying again.")
        }
        fetchedDrafts[saved.id] = .now
        drafts.removeAll { $0.id == saved.id }
        drafts.insert(saved, at: 0)
        if sending {
            Haptics.tap()
            leave(saved, .send, body: nil, message: "Sending to \(saved.to)")
        } else {
            Haptics.success()
            show("Saved to Drafts")
        }
    }

    /// An open menu and a trust check can both outlive the displayed revision.
    @discardableResult
    func act(on reviewed: DraftReview, _ exit: DraftExit) async -> Bool {
        let d = reviewed.draft
        guard !d.needsMac else { show("Review this draft on your Mac."); return false }
        if draftKeyTrusted != true { await registerDraftKey() }
        guard !Task.isCancelled, api.pairing.current, leavingDrafts[d.id] == nil else { return false }
        guard draftKeyTrusted == true else {
            Haptics.error()
            show("Trust this iPhone’s key on the server to change drafts.")
            return false
        }
        guard current(reviewed) else {
            show("This draft changed. Review it again.")
            return false
        }
        if exit == .send && reviewed.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
        let body = exit == .send && reviewed.text != d.text ? reviewed.text : nil
        Haptics.tap()
        leave(d, exit, body: body, message: exit == .send ? "Sending to \(d.recipient)" : "Draft deleted")
        return true
    }

    /// A reply written here with no draft in Logios yet: save it there, then send it like any draft.
    @discardableResult
    func sendReply(_ mail: Mail) async -> Bool {
        guard let reviewed = ReplyReview(mail) else {
            show("Check the sender and reply in Drafts before sending.")
            return false
        }
        if draftKeyTrusted != true { await registerDraftKey() }
        guard draftKeyTrusted == true else {
            Haptics.error()
            show("This iPhone can't send yet: Logios doesn't trust it.")
            return false
        }
        guard let saved = await saveDraft(mail.id, sending: reviewed) else { return false }
        return await act(on: DraftReview(draft: saved, text: reviewed.message.text), .send)
    }

    private func leave(_ d: MailDraft, _ exit: DraftExit, body: String?, message: String) {
        withAnimation(Motion.smooth) { leavingDrafts[d.id] = exit }
        draftWork[d.id]?.cancel()
        // Keeps running for a little while if he leaves the app during the undo window.
        let server = Shared.server
        let bg = UIApplication.shared.beginBackgroundTask(withName: "draft-\(d.id)")
        draftWork[d.id] = Task { [weak self] in
            defer { UIApplication.shared.endBackgroundTask(bg) }
            try? await Task.sleep(for: .seconds(Self.draftUndoSeconds))
            guard !Task.isCancelled, let self else { return }
            guard server == Shared.server else {
                self.draftWork[d.id] = nil
                self.leavingDrafts[d.id] = nil
                self.show("Server changed. Draft action cancelled.")
                return
            }
            await self.finishLeaving(d, exit, body: body)
        }
        show(message, seconds: Self.draftUndoSeconds) { [weak self] in
            guard let self else { return }
            self.draftWork[d.id]?.cancel()
            self.draftWork[d.id] = nil
            withAnimation(Motion.smooth) { self.leavingDrafts[d.id] = nil }
        }
    }

    private func finishLeaving(_ d: MailDraft, _ exit: DraftExit, body: String?) async {
        draftWork[d.id] = nil
        do {
            _ = try await api.draftAction(d.id, sign(exit == .send ? "send" : "delete", d, body: body))
            goneDrafts[d.id] = .now
            draftFates[d.id] = exit == .send ? .sent(d.recipient) : .deleted
            drafts.removeAll { $0.id == d.id }
            draftEdits[d.id] = nil
            leavingDrafts[d.id] = nil
            if exit == .send {
                // Logios moves a conversation to Waiting when a reply goes out.
                if d.kind == .reply, let conversation = d.conversation, let m = mail(conversation), m.isOpen {
                    patch(m.id) { $0.state = .snoozed; $0.draft = nil }
                    closed[m.id] = .now
                    Push.clear(mails: [m.id])
                }
                Haptics.success()
                show("Sent to \(d.recipient)")
            }
        } catch {
            withAnimation(Motion.smooth) { leavingDrafts[d.id] = nil }
            Haptics.error()
            show(exit == .send ? "Not sent: \(error.localizedDescription)" : "Not deleted: \(error.localizedDescription)")
            await refreshDrafts()
        }
    }

    /// A draft a chat card shows: fetched when the list doesn't have it yet
    /// (Hermes just made it) or any more (sent or deleted since).
    func loadDraft(_ id: String) async {
        guard draft(id) == nil, draftFates[id] == nil, leavingDrafts[id] == nil else { return }
        guard let state = try? await api.draftState(id) else { return }
        switch state {
        case .draft(let d):
            if draft(id) == nil, goneDrafts[id] == nil {
                fetchedDrafts[id] = .now
                drafts.append(d)
            }
        case .sent(let to):
            draftFates[id] = .sent(to)
        case .gone:
            draftFates[id] = .deleted
        }
    }

    /// logios://draft/<id> (Hermes links to a draft it made): Drafts, with that draft open.
    func openDraft(_ id: String?) {
        mailTab = .drafts
        inboxFilter = nil
        open(.mail)
        guard let id else { return }
        Task {
            if draft(id) == nil { await refreshDrafts() }
            if draft(id) != nil {
                try? await Task.sleep(for: .milliseconds(350))
                composing = .draft(id)
            } else {
                show("That draft is gone: sent or deleted.")
            }
        }
    }
}
