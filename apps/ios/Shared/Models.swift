import Foundation

// The data model of the Hermes board server (`/api/snapshot` and friends).
// Times are milliseconds since 1970, as the server sends them. Everything the
// server may leave out is optional so a new or missing field never breaks a decode.

typealias Millis = Double

extension Millis {
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
    static var now: Millis { Date().timeIntervalSince1970 * 1000 }
}

// MARK: - Mail

enum MailBucket: String, Codable, Sendable { case needs, fyi }
enum MailState: String, Codable, Sendable { case open, archived, sent, snoozed }
enum BriefState: String, Codable, Sendable { case idle, loading, ready, error }

struct MailTag: Codable, Hashable, Sendable {
    var label: String
    var tone: String
}

struct MailMessage: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case incoming, outgoing, note }
    var id: String
    var kind: Kind
    var sender: String
    var at: Millis
    var text: String
    /// The original HTML, only for designed mails (sections, colours, images).
    var html: String? = nil
}

struct Mail: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var from: String
    var address: String
    var service: Bool?
    var subject: String
    var receivedAt: Millis
    var summary: String
    var brief: [String]?
    var body: String?
    var draft: String?
    var tag: MailTag?
    var bucket: MailBucket
    var state: MailState
    var account: String?
    var mailbox: String?
    var project: String?
    var url: String?
    var count: Int?
    var bulk: Bool?
    var messages: [MailMessage]?
    var loaded: Bool?
    var briefState: BriefState?
    var draftSaved: Bool?
    var drafting: Bool?

    var points: [String] { brief ?? [] }
    var isOpen: Bool { state == .open }
}

/// A reply or a new mail waiting in Logios to be sent: Hermes's, or one he
/// saved. He edits and sends it from the app; `base` is the version the board
/// gave, and Logios only touches a draft that is still that version.
struct MailDraft: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case reply, new }
    var id: String
    var conversation: String?
    var kind: Kind
    var account: String?
    var to: String
    var toName: String?
    var service: Bool?
    struct Recipients: Codable, Hashable, Sendable {
        var addresses: [String]

        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            if let list = try? value.decode([String].self) {
                addresses = list
            } else {
                addresses = try value.decode(String.self).split(separator: ",").map {
                    $0.trimmingCharacters(in: .whitespacesAndNewlines)
                }
            }
        }

        func encode(to encoder: Encoder) throws {
            var value = encoder.singleValueContainer()
            try value.encode(addresses)
        }
    }

    var cc: Recipients?
    var bcc: Recipients?
    var from: String?
    var mailbox: String?
    var project: String?
    var subject: String
    var text: String
    var base: String
    var at: Millis
    /// hermes (an agent wrote it), app (he saved it here), nil (typed in Logios).
    var by: String?
    struct File: Codable, Hashable, Sendable { var name: String? }
    var files: [File]?
    var formatting: String?
    var attachments: Bool?

    var hasFiles: Bool { attachments == true || files?.isEmpty == false }
    var needsMac: Bool {
        hasFiles || formatting != nil || to.wholeMatch(of: /[^\s,;<>@]+@[^\s,;<>@]+/) == nil ||
            cc?.addresses.isEmpty == false || bcc?.addresses.isEmpty == false
    }
    var url: String?

    var byHermes: Bool { by == "hermes" || by == "agent" }
    var recipient: String { (toName ?? "").isEmpty ? to : toName ?? to }
    /// "Re: " once for a reply, however many replies deep.
    var shownSubject: String {
        let t = subject.trimmingCharacters(in: .whitespaces)
        guard kind == .reply else { return t.isEmpty ? "(no subject)" : t }
        if t.isEmpty { return "Re:" }
        return t.range(of: #"^(re|aw|antw)\s*:"#, options: [.regularExpression, .caseInsensitive]) != nil ? t : "Re: \(t)"
    }
}

struct DigestItem: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case reply, money, deadline, appointment, other }
    var id: String
    var title: String
    var why: String
    var kind: Kind
    var due: Millis?
    var from: String?
    var project: String?
    var url: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        why = (try? c.decode(String.self, forKey: .why)) ?? ""
        kind = (try? c.decode(Kind.self, forKey: .kind)) ?? .other
        due = try? c.decodeIfPresent(Millis.self, forKey: .due)
        from = try? c.decodeIfPresent(String.self, forKey: .from)
        project = try? c.decodeIfPresent(String.self, forKey: .project)
        url = try? c.decodeIfPresent(String.self, forKey: .url)
    }
}

struct Digest: Codable, Hashable, Sendable {
    var at: Millis
    var headline: String
    var items: [DigestItem]
    var rest: String?
}

struct HandledGroup: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var label: String
    var detail: String
    var count: Int
    var senders: [String]
}

// MARK: - Code

enum ThreadStatus: String, Codable, Sendable { case running, waiting, finished }

struct CodeThread: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var title: String
    var project: String
    var provider: String
    var model: String
    var status: ThreadStatus
    var settled: Bool
    var startedAt: Millis
    var updatedAt: Millis
    var note: String?
    var pr: Int?
    var parentId: String?
    var tokens: Double
    var machine: String?
    var url: String?
}

struct UsageDay: Codable, Hashable, Sendable {
    var date: Millis
    var tokens: [String: Double]
    /// What those tokens would cost at API list prices, US dollars per provider.
    var cost: [String: Double]?
    var threadsStarted: Int

    var total: Double { tokens.values.reduce(0, +) }
    var costTotal: Double { cost?.values.reduce(0, +) ?? 0 }
}

struct ProjectUsage: Codable, Hashable, Sendable {
    var project: String
    var tokens: Double
    var cost: Double?
}

// MARK: - Limits

struct LimitWindow: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var label: String
    var hours: Double
    var used: Double
    /// 0 when the window hasn't started.
    var resetsAt: Millis

    /// Share of the window still available, 0...1. Limits are shown as what's left.
    var left: Double { max(0, min(1, 1 - used)) }
}

struct Subscription: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var provider: String
    var name: String
    var plan: String
    var color: String
    var price: Double?
    var renewsAt: Millis?
    var paused: Bool?
    var connected: Bool?
    var detected: Bool?
    var checkedAt: Millis?
    var resets: Int?
    var windows: [LimitWindow]
    /// This calendar month's tokens at API list prices, US dollars.
    var apiCost: Double?

    var noData: Bool { connected == false }
    var isPaused: Bool { paused == true }
}

// MARK: - Machines

struct Battery: Codable, Hashable, Sendable {
    var percent: Double
    var charging: Bool
}

struct MachineStats: Codable, Hashable, Sendable {
    var uptimeSec: Double
    var load: [Double]
    var cores: Double
    var memUsed: Double
    var memTotal: Double
    var diskUsed: Double
    var diskTotal: Double
    var battery: Battery?
    var tempC: Double?
    var reportedAt: Millis

    var cpuFraction: Double? = nil
    var cpu: Double { cpuFraction ?? min(1, (load.first ?? 0) / max(1, cores)) }
    var memory: Double { memTotal > 0 ? memUsed / memTotal : 0 }
    var disk: Double { diskTotal > 0 ? diskUsed / diskTotal : 0 }
}

struct Service: Codable, Hashable, Identifiable, Sendable {
    enum Status: String, Codable, Sendable { case up, down, unknown }
    var id: String
    var name: String
    var detail: String?
    var status: Status
    var latencyMs: Double?
    var url: String?
}

struct MachineSession: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case t3, hermes, ssh }
    enum Status: String, Codable, Sendable { case running, waiting, idle }
    var id: String
    var kind: Kind
    var title: String
    var detail: String?
    var status: Status
    var since: Millis
    var url: String?
}

struct Machine: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case server, laptop, phone, other }
    var id: String
    var name: String
    var os: String
    var kind: Kind
    var primary: Bool
    var selfHost: Bool?
    var online: Bool
    var lastSeen: Millis?
    var ip: String
    var dns: String?
    var connection: String?
    var relay: String?
    var rxBytes: Double?
    var txBytes: Double?
    var tailscale: String?
    var keyExpiry: Millis?
    var exitNode: Bool?
    var stats: MachineStats?
    var services: [Service]?
    var sessions: [MachineSession]?

    var isSelf: Bool { selfHost == true }

    enum CodingKeys: String, CodingKey {
        case id, name, os, kind, primary, online, lastSeen, ip, dns, connection, relay, rxBytes, txBytes
        case tailscale, keyExpiry, exitNode, stats, services, sessions
        case selfHost = "self"
    }
    /// "Sam's MacBook Pro" reads better as "MacBook Pro" in a narrow column.
    var shortName: String {
        if let r = name.range(of: #"^\S+[’']s\s+"#, options: .regularExpression) {
            return String(name[r.upperBound...])
        }
        return name
    }
}

// MARK: - Snapshot

struct SourceState: Codable, Hashable, Sendable {
    var ok: Bool
    var message: String?
    var at: Millis
}

enum SourceID: String, CaseIterable, Sendable {
    case mail, hermes, t3, tailscale, mac

    var name: String {
        switch self {
        case .mail: "Logios"
        case .hermes: "Hermes"
        case .t3: "T3 Code"
        case .tailscale: "Tailscale"
        case .mac: "The Mac"
        }
    }
}

struct MailCounts: Codable, Hashable, Sendable {
    var needs: Int
    var fyi: Int
}

struct Snapshot: Codable, Sendable {
    var generatedAt: Millis
    var digest: Digest?
    var digestRunning: Bool?
    var mails: [Mail]
    /// Unsent drafts; nil when Logios didn't answer.
    var drafts: [MailDraft]?
    var handled: [HandledGroup]
    var mailTotalToday: Int?
    var mailCounts: MailCounts?
    var threads: [CodeThread]
    var settledTotal: Int?
    var startedToday: Int?
    var usage: [UsageDay]
    var projects: [ProjectUsage]
    var machines: [Machine]
    var subscriptions: [Subscription]
    var sources: [String: SourceState]?
    /// Messages Hermes sent without being asked (scheduled jobs, scripts), the last 30.
    var feed: [FeedMessage]?
}

/// One of those messages: Markdown, with `MEDIA:` lines for images.
struct FeedMessage: Codable, Hashable, Sendable {
    var id: String
    var at: Millis
    var title: String?
    var text: String

    /// Never lets one odd message break the whole snapshot.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        at = (try? c.decode(Millis.self, forKey: .at)) ?? 0
        title = try? c.decode(String.self, forKey: .title)
        text = (try? c.decode(String.self, forKey: .text)) ?? ""
    }
}

struct MailDetail: Codable, Sendable {
    var messages: [MailMessage]?
    var summary: String?
    var brief: [String]?
    var draft: String?
}

// MARK: - Home Screen widgets

/// The board's list of Hermes widgets.
struct HermesWidgetList: Codable, Sendable {
    /// One atomic record prevents partially refreshed light and dark pictures from mixing.
    struct Pictures: Codable, Sendable {
        let id: String
        let version: String
        let dark: Data
        let light: Data
    }

    struct Item: Codable, Sendable {
        var id: String
        var title: String
        var version: String?
        var ready: Bool?

        func pictureFile(in directory: URL, size: String) -> URL {
            let safe = String(id.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "_" })
            return directory.appending(path: "\(safe)-\(size).plist")
        }

        func cachedImages(in directory: URL, size: String) -> Pictures? {
            guard ready != false, let version,
                  let data = try? Data(contentsOf: pictureFile(in: directory, size: size)),
                  let pair = try? PropertyListDecoder().decode(Pictures.self, from: data),
                  pair.id == id, pair.version == version else { return nil }
            return pair
        }
    }
    struct Background: Codable, Sendable {
        var dark: String
        var light: String
    }
    var widgets: [Item]
    var background: Background?

    /// Keep a request started before a confirmed deletion from restoring the old list.
    struct Cache: Sendable {
        let file: URL
        private let original: Data?

        init(file: URL) {
            self.file = file
            original = try? Data(contentsOf: file)
        }

        var list: HermesWidgetList? {
            original.flatMap { try? JSONDecoder().decode(HermesWidgetList.self, from: $0) }
        }

        func matches(_ other: Self) -> Bool { original == other.original }

        func removing(_ id: String) throws -> Data {
            // Even an empty list supersedes a first fetch still in flight.
            var list = list ?? HermesWidgetList(widgets: [])
            list.widgets.removeAll { $0.id == id }
            return try JSONEncoder().encode(list)
        }
    }

    func selected(_ id: String?) -> Item? {
        guard let id else { return widgets.first }
        return widgets.first { $0.id == id }
    }
}
