import Foundation

/// The private server verifies the paired credential on every request.
enum API {
    struct Failure: LocalizedError {
        var message: String
        var errorDescription: String? { message }
    }

    private static func request(_ path: String, method: String = "GET", body: (any Encodable)? = nil, timeout: TimeInterval = 30) throws -> URLRequest {
        var req = URLRequest(url: Shared.server.appending(path: path))
        Pairing.authorize(&req)
        req.httpMethod = method
        req.timeoutInterval = timeout
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let body { req.httpBody = try JSONEncoder().encode(body) }
        return req
    }

    private static func send<T: Decodable>(_ req: URLRequest, as: T.Type = T.self) async throws -> T {
        let (data, res) = try await URLSession.shared.data(for: req)
        if let http = res as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            let msg = (try? JSONDecoder().decode(ServerError.self, from: data))?.error ?? "\(http.statusCode)"
            throw Failure(message: msg)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    struct ServerError: Decodable { var error: String? }
    struct OK: Decodable { var ok: Bool?; var message: String? }

    static func snapshot() async throws -> (Snapshot, Data) { try await Shared.fetchSnapshot() }

    static func inbox() async throws -> Inbox {
        try await send(request("api/mail/workspace"))
    }

    static func saveGroups(_ groups: [Inbox.Group], previous: [Inbox.Group]) async throws -> [Inbox.Group] {
        struct Response: Decodable { var groups: [Inbox.Group] }
        return try await send(request("api/mail/groups", method: "POST",
            body: ["previous": previous, "groups": groups]), as: Response.self).groups
    }

    static func label(_ id: String, as bucket: MailBucket) async throws {
        _ = try await send(request("api/mail/label", method: "POST",
            body: ["id": id, "label": bucket.rawValue]), as: OK.self)
    }

    static func mail(_ id: String) async throws -> MailDetail {
        try await send(request("api/mail/\(id)"))
    }

    /// Ask Hermes to read the conversation. Slow (10 to 60 seconds).
    static func brief(_ id: String) async throws -> MailDetail {
        try await send(request("api/mail/\(id)/brief", method: "POST", timeout: 240))
    }

    /// Hermes writes the reply now, or revises `current` following `instruction`.
    static func writeDraft(_ id: String, instruction: String?, current: String?) async throws -> MailDetail {
        struct B: Encodable { var instruction: String?; var current: String? }
        return try await send(request("api/mail/\(id)/write", method: "POST", body: B(instruction: instruction, current: current), timeout: 240))
    }

    /// Logios statuses: open (needs him), waiting (on the other side), done.
    static func setStatus(_ ids: [String], _ status: String) async throws {
        struct B: Encodable { var ids: [String]; var status: String }
        _ = try await send(request("api/mail/status", method: "POST", body: B(ids: ids, status: status)), as: OK.self)
    }

    struct DraftResult: Decodable { var ok: Bool?; var message: String?; var draft: MailDraft? }

    /// Hand a reply to Logios as a draft. It comes back as the draft, once Logios has made it.
    static func saveDraft(_ id: String, body: String) async throws -> MailDraft? {
        struct B: Encodable { var body: String }
        let r: DraftResult = try await send(request("api/mail/\(id)/draft", method: "POST", body: B(body: body), timeout: 30))
        if r.ok != true { throw Failure(message: r.message ?? "rejected") }
        return r.draft
    }

    static func createDraft(_ message: NewMail) async throws -> MailDraft {
        struct Response: Decodable { let draft: MailDraft }
        return try await send(request("api/mail/new", method: "POST", body: message), as: Response.self).draft
    }

    /// Every unsent draft, fresh from Logios.
    static func drafts() async throws -> [MailDraft] {
        struct R: Decodable { var drafts: [MailDraft] }
        return try await send(request("api/drafts", timeout: 15), as: R.self).drafts
    }

    /// One draft, or what became of it: sent (with who to), or gone.
    static func draftState(_ id: String) async throws -> DraftState {
        struct R: Decodable { var state: String; var draft: MailDraft?; var to: String?; var toName: String? }
        let r = try await send(request("api/drafts/\(id)", timeout: 15), as: R.self)
        switch r.state {
        case "draft": if let d = r.draft { return .draft(d) }
        case "sent": return .sent((r.toName ?? "").isEmpty ? r.to ?? "" : r.toName ?? "")
        default: break
        }
        return .gone
    }

    enum DraftState { case draft(MailDraft), sent(String), gone }

    /// Edit, send or delete a draft, signed on this phone. Logios checks the
    /// signature and that the draft is still what was signed for.
    static func draftAction(_ id: String, _ signed: DraftKey.Signed) async throws -> MailDraft? {
        let r: DraftResult = try await send(request("api/mail/drafts/\(id)", method: "POST", body: signed, timeout: 40))
        if r.ok != true { throw Failure(message: r.message ?? "Logios refused") }
        return r.draft
    }

    /// Hermes rewrites a draft as told. Slow (10 to 60 seconds).
    static func reviseDraft(_ id: String, instruction: String?, current: String) async throws -> String {
        struct B: Encodable { var instruction: String?; var current: String }
        struct R: Decodable { var draft: String }
        return try await send(request("api/mail/drafts/\(id)/write", method: "POST", body: B(instruction: instruction, current: current), timeout: 240), as: R.self).draft
    }

    /// Offers this phone's draft key to the board. nil trusted: Logios didn't say.
    static func registerDraftKey(_ key: String, name: String) async throws -> Bool? {
        struct B: Encodable { var key: String; var name: String }
        struct R: Decodable { var id: String?; var trusted: Bool? }
        return try await send(request("api/mail/device", method: "POST", body: B(key: key, name: name), timeout: 15), as: R.self).trusted
    }

    /// The models the chat can use (his Claude subscription's), and the efforts.
    static func chatModels() async throws -> ChatModels {
        try await send(request("api/chat/models", timeout: 25))
    }

    /// Hermes goes through the inbox and says what matters. Slow (30 to 120 seconds).
    static func digest() async throws -> Digest {
        try await send(request("api/digest", method: "POST", timeout: 300))
    }

    /// Where the board sends pushes. `env` is sandbox (Xcode builds) or production (TestFlight).
    static func registerPush(token: String, env: String, device: String) async throws {
        struct B: Encodable { var token: String; var env: String; var device: String }
        _ = try await send(request("api/push/register", method: "POST", body: B(token: token, env: env, device: device)), as: OK.self)
    }

    static func saveSubscriptions(_ subs: [Subscription]) async throws {
        _ = try await send(request("api/subscriptions", method: "PUT", body: subs), as: OK.self)
    }

    /// Where a reply stands on the board: the first event of every stream.
    struct RunState: Decodable, Sendable {
        var text: String
        var activity: String?
        var tool: String?
        var steps: Int?
        var done: Bool
        var failed: Bool
        var stopped: Bool?
        var mail: ChatMail?
    }

    enum ChatEvent: Decodable, Sendable {
        case state(RunState), delta(String), activity(String, tool: String?), error(String), done(RunState?), beat

        init(from decoder: Decoder) throws {
            struct Raw: Decodable { var type: String; var text: String?; var label: String?; var tool: String?; var message: String? }
            let r = try Raw(from: decoder)
            switch r.type {
            case "state": self = .state(try RunState(from: decoder))
            case "delta": self = .delta(r.text ?? "")
            case "activity": self = .activity(r.label ?? "", tool: r.tool)
            case "error": self = .error(r.message ?? "Hermes didn't answer.")
            case "done": self = .done(try? RunState(from: decoder))
            default: self = .beat
            }
        }
    }

    /// The board no longer knows this reply (it restarted while Hermes was writing).
    struct RunGone: Error {}

    /// Send a message to Hermes as reply `id` and stream it (server-sent events).
    /// The reply keeps going on the board if this connection drops; `followReply` picks it up.
    static func sendChat(_ text: String, images: [String] = [], id: String, session: String?, label: String?, model: String?, effort: String?, previous: String?, confirm: Bool) -> AsyncThrowingStream<ChatEvent, Error> {
        struct B: Encodable { var text: String; var images: [String]?; var id: String; var session: String?; var label: String?; var model: String?; var effort: String?; var previous: String?; var confirm: Bool? }
        let body = B(text: text, images: images.isEmpty ? nil : images, id: id, session: session, label: label, model: model, effort: effort, previous: previous, confirm: confirm ? true : nil)
        return events { try request("api/chat", method: "POST", body: body, timeout: 900) }
    }

    /// A reply already on its way: where it stands, then the rest of it.
    static func followReply(_ id: String) -> AsyncThrowingStream<ChatEvent, Error> {
        events { try request("api/chat/runs/\(id)", timeout: 900) }
    }

    static func stopReply(_ id: String) async throws {
        _ = try await send(request("api/chat/runs/\(id)/stop", method: "POST", timeout: 10), as: OK.self)
    }

    /// The Live Activity's push token, so the board can move it while the app is away.
    static func attachActivity(_ id: String, token: String, env: String) async {
        struct B: Encodable { var token: String; var env: String }
        _ = try? await URLSession.shared.data(for: request("api/chat/runs/\(id)/activity", method: "POST", body: B(token: token, env: env)))
    }

    // MARK: Hermes widgets on Home

    /// Every widget Hermes made, and the ones on Home in order.
    static func widgets() async throws -> WidgetBoardState {
        try await send(request("api/widgets", timeout: 15))
    }

    /// Saves Home's order and sizes. Widgets left out stay on the board, off Home.
    static func saveHome(_ items: [HomeSlot]) async throws -> [HomeSlot] {
        struct B: Encodable { var items: [HomeSlot] }
        struct R: Decodable { var home: [HomeSlot] }
        return try await send(request("api/home/widgets", method: "PUT", body: B(items: items)), as: R.self).home
    }

    /// Deletes a widget everywhere, the iOS Home Screen widget too.
    static func deleteWidget(_ id: String) async throws {
        _ = try await send(request("api/widgets/\(id)", method: "DELETE"), as: OK.self)
    }

    /// Hermes makes a widget, or changes `widget`, as reply `id`. Follow it with `followReply`.
    static func askWidget(_ text: String, id: String, widget: String?, size: WidgetSize?) async throws {
        struct B: Encodable { var id: String; var text: String; var widget: String?; var size: WidgetSize? }
        _ = try await send(request("api/widgets/ask", method: "POST", body: B(id: id, text: text, widget: widget, size: size)), as: OK.self)
    }

    /// The board's picture of a widget, nil while it isn't rendered.
    static func widgetImage(_ id: String, size: WidgetSize, scheme: String, version: String?) async -> Data? {
        var comps = URLComponents(url: Shared.server.appending(path: "api/widgets/\(id)/image"), resolvingAgainstBaseURL: false)
        comps?.queryItems = [
            URLQueryItem(name: "family", value: size.rawValue),
            URLQueryItem(name: "scheme", value: scheme),
            URLQueryItem(name: "v", value: version ?? "0"),
        ]
        guard let url = comps?.url else { return nil }
        var req = URLRequest(url: url)
        Pairing.authorize(&req)
        req.timeoutInterval = 15
        guard let (data, res) = try? await URLSession.shared.data(for: req),
              (res as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return data
    }

    /// The board's live page of a widget at one size, for a web view.
    static func widgetPageURL(_ id: String, size: WidgetSize, scheme: String, version: String?) -> URL? {
        var comps = URLComponents(url: Shared.server.appending(path: "api/widgets/\(id)/page"), resolvingAgainstBaseURL: false)
        comps?.queryItems = [
            URLQueryItem(name: "family", value: size.rawValue),
            URLQueryItem(name: "scheme", value: scheme),
            URLQueryItem(name: "v", value: version ?? "0"),
        ]
        return comps?.url
    }

    /// The page's HTML, for when the web view can't load it itself.
    static func widgetPage(_ url: URL) async -> String? {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        Pairing.authorize(&req)
        req.setValue("text/html", forHTTPHeaderField: "Accept")
        guard let (data, res) = try? await URLSession.shared.data(for: req),
              (res as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func events(_ make: @escaping @Sendable () throws -> URLRequest) -> AsyncThrowingStream<ChatEvent, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    var req = try make()
                    req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    let (bytes, res) = try await URLSession.shared.bytes(for: req)
                    if let http = res as? HTTPURLResponse, http.statusCode != 200 {
                        if ChatStreamStatus.canResume(http.statusCode) {
                            throw URLError(.networkConnectionLost)
                        }
                        if http.statusCode == 409 { throw Failure(message: "This permission expired. Ask again.") }
                        if http.statusCode == 401 { throw Failure(message: "Reconnect to Logios in Home.") }
                        if http.statusCode == 404 { throw RunGone() }
                        throw Failure(message: "Hermes did not answer (\(http.statusCode))")
                    }
                    for try await line in bytes.lines {
                        guard line.hasPrefix("data: ") else { continue }
                        let json = Data(line.dropFirst(6).utf8)
                        if let event = try? JSONDecoder().decode(ChatEvent.self, from: json) {
                            continuation.yield(event)
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}

/// What the chat can run on. `current` is Hermes's own default.
struct ChatModels: Codable, Sendable {
    struct Option: Codable, Hashable, Sendable, Identifiable {
        var id: String
        var label: String
    }
    struct Routes: Codable, Sendable { var vision: String? }
    var routes: Routes?
    var provider: String
    var current: String?
    var models: [Option]
    var efforts: [String]
}
