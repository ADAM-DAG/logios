import Foundation

/// Structured results accompany both completed and resumed Hermes replies.
struct ChatMail: Codable, Hashable, Sendable {
    struct Result: Codable, Hashable, Sendable {
        var subject: String
        var from: String
        var folder: String?
        var mailbox: String?
        var sent: Bool?
        var canMarkDone: Bool?
    }

    struct Draft: Codable, Hashable, Sendable { var id: String }
    struct Change: Codable, Hashable, Sendable {
        var ids: [String]
        var state: String
    }

    var coverage: String?
    var gaps: [String]?
    var results: [Result]?
    var drafts: [Draft]?
    var labels: Int?
    var more: Bool?
    var readMore: Bool?
    var confirm: Bool?
    var statusAction: String?
    var statusChange: Change?
    var canMarkDone: Bool?
    var undoDone: Bool?

    var approvalTitle: String? {
        guard confirm == true else { return nil }
        guard let statusAction else { return "Allow once" }
        guard ["Mark done", "Reopen"].contains(statusAction), results?.isEmpty == false else { return nil }
        return statusAction
    }
}
