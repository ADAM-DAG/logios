import Foundation

struct Inbox: Decodable, Sendable {
    struct Box: Decodable, Identifiable, Sendable {
        var id: String
        var user: String
        var label: String
        var sending: Bool?
    }

    struct Group: Codable, Identifiable, Sendable {
        var id: String
        var name: String
        var accounts: [String]
    }

    var boxes: [Box]
    var groups: [Group]?

    enum Filter: Hashable {
        case project(String), box(String), group(String)
    }

    // Never silently send from another address when composing inside a filter.
    func sender(for filter: Filter?) -> Box? {
        let options: [Box]
        switch filter {
        case .box(let id): return boxes.first { $0.id == id }
        case .group(let id):
            let members = groups?.first { $0.id == id }?.accounts ?? []
            options = boxes.filter { members.contains($0.id) }
        case .project(let name): options = boxes.filter { $0.label == name }
        case nil: options = boxes
        }
        return options.first { $0.sending == true } ?? options.first
    }

    func updating(_ group: Group, removing: Bool) -> [Group] {
        var list = groups ?? []
        if removing {
            list.removeAll { $0.id == group.id }
        } else if let i = list.firstIndex(where: { $0.id == group.id }) {
            list[i] = group
        } else {
            list.append(group)
        }
        return list
    }

    func includes(_ mail: Mail, in filter: Filter?) -> Bool {
        switch filter {
        case nil: true
        case .project(let name): mail.project == name
        case .box(let id): mail.account == id
        case .group(let id):
            groups?.first { $0.id == id }?.accounts.contains(mail.account ?? "") == true
        }
    }

    func name(_ filter: Filter?) -> String? {
        switch filter {
        case nil: nil
        case .project(let name): name
        case .box(let id): boxes.first { $0.id == id }?.user
        case .group(let id): groups?.first { $0.id == id }?.name
        }
    }
}

/// A preview can become a reader before the server answers. Keep one request
/// per opened conversation alive across that transition, owned by the pairing.
@MainActor
final class MailDetailLoads {
    private var pending: [String: Task<Void, Never>] = [:]

    func request(_ id: String, fetch: @escaping @MainActor () async -> Void) -> Task<Void, Never> {
        if let task = pending[id] { return task }
        let task = Task {
            defer { pending[id] = nil }
            if !Task.isCancelled { await fetch() }
        }
        pending[id] = task
        return task
    }

    func cancelAll() {
        for task in pending.values { task.cancel() }
    }
}

/// The phone may create one plain text draft. Sending always requires a second, signed request.
struct NewMail: Encodable, Equatable, Sendable {
    var account = ""
    var to = ""
    var subject = ""
    var text = ""

    var hasChanges: Bool { !to.isEmpty || !subject.isEmpty || !text.isEmpty }
    var normalized: NewMail {
        NewMail(account: account, to: to.trimmingCharacters(in: .whitespacesAndNewlines),
                subject: subject.trimmingCharacters(in: .whitespaces), text: text)
    }
    var fieldIssue: String? {
        if !to.isEmpty && (to.utf8.count > 254 || to.wholeMatch(of: /[^\s,;<>@]+@[^\s,;<>@]+/) == nil) {
            return "Enter one email address. Use your Mac for multiple recipients."
        }
        if subject.utf8.count > 998 || subject.contains(where: \.isNewline) { return "Use a shorter, single-line subject." }
        if text.utf8.count > 64_000 { return "Shorten this message before saving." }
        return nil
    }
    var problem: String? {
        if account.isEmpty { return "Choose an inbox." }
        if to.isEmpty { return "Add a recipient." }
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Write a message first." }
        return fieldIssue
    }
    func matches(_ d: MailDraft, from mailbox: String, replyingTo conversation: String? = nil) -> Bool {
        problem == nil && !d.needsMac && !mailbox.isEmpty &&
            d.kind == (conversation == nil ? .new : .reply) && d.conversation == conversation &&
            (conversation == nil || d.id == conversation) &&
            d.id.wholeMatch(of: /[a-f0-9]{32}/) != nil && d.base.wholeMatch(of: /[a-f0-9]{64}/) != nil &&
            d.account == account && d.mailbox == mailbox && (d.from == nil || d.from == mailbox) &&
            d.to == to && d.subject == subject && d.text == text
    }
}

/// Only a reply with a known sender and recipient can go straight from Save to Send.
struct ReplyReview: Equatable {
    let conversation: String
    let mailbox: String
    let message: NewMail

    init?(_ mail: Mail) {
        guard let account = mail.account, let mailbox = mail.mailbox, !mailbox.isEmpty,
              let text = mail.draft, mail.id.wholeMatch(of: /[a-f0-9]{32}/) != nil else { return nil }
        let message = NewMail(account: account, to: mail.address, subject: mail.subject, text: text)
        guard message.problem == nil else { return nil }
        self.message = message
        self.mailbox = mailbox
        conversation = mail.id
    }

    func matches(_ saved: MailDraft) -> Bool {
        message.matches(saved, from: mailbox, replyingTo: conversation)
    }
}

/// Keep the exact revision and any unsaved edits shown when an action was offered.
struct DraftReview: Equatable {
    let draft: MailDraft
    let text: String

    /// A signed update can change the body, timestamp and revision, never its recipients.
    func acceptsUpdate(_ saved: MailDraft) -> Bool {
        guard !draft.needsMac, saved.base != draft.base, saved.base.wholeMatch(of: /[a-f0-9]{64}/) != nil else { return false }
        var expected = draft
        expected.text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        expected.base = saved.base
        expected.at = saved.at
        return saved == expected
    }
}
