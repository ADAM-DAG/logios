import Foundation

/// Where a notification tap or a logios:// link goes. Parsed once, the same way
/// for every push kind, so a tap always lands somewhere: anything unknown, or a
/// push without a route, opens Home.
///
/// The board sends `{"aps":…, "route": "hermes"|"mail"|"home", "id"?: …}`:
/// - hermes + run id: a reply nobody watched; hermes + feed id: a scheduled or posted message
/// - mail + conversation id: that mail; mail without id: a batch, the list
/// - home (widget asks, automation errors, the briefing)
enum PushRoute: Equatable, Sendable {
    case home
    case mail(String?)
    /// logios://draft/<id>: a draft Hermes made; logios://drafts: the list.
    case draft(String?)
    case hermes(String?)
    case code
    case machines

    init(route: String?, id: String?) {
        let id = id.flatMap(Self.clean)
        switch route.flatMap(Self.clean)?.lowercased() {
        case "mail", "mails", "inbox": self = .mail(id)
        case "draft", "drafts": self = .draft(id)
        // A widget ask is followed on Home, not in a chat.
        case "hermes", "chat": self = id?.hasPrefix("widget-") == true ? .home : .hermes(id)
        case "code", "threads": self = .code
        case "machines", "machine": self = .machines
        default: self = .home
        }
    }

    /// The notification's payload. `route` and `id` are top-level keys; the id
    /// is a string from the board, but a number from a hand-made test still works.
    init(userInfo: [AnyHashable: Any]) {
        self.init(route: Self.string(userInfo["route"]), id: Self.string(userInfo["id"]))
    }

    /// logios://mail, logios://mail/48213, logios://hermes/<run id>, logios://home …
    init(url: URL) {
        let path = url.pathComponents.filter { $0 != "/" }
        self.init(route: url.host(), id: path.first)
    }

    private static func string(_ value: Any?) -> String? {
        switch value {
        case let s as String: s
        case let n as NSNumber: n.stringValue
        default: nil
        }
    }

    private static func clean(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }
}
