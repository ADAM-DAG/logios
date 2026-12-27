import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Where the app and its widgets meet: the server address and the last snapshot.
enum Shared {
    static let group = "group.org.example.logios"
    static let defaultServer = "https://server.invalid"

    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }

    static var server: URL {
        let raw = defaults.string(forKey: "server") ?? defaultServer
        return URL(string: raw) ?? URL(string: defaultServer)!
    }

    private static var container: URL {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
            ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    }

    static var snapshotFile: URL { container.appending(path: "snapshot.json") }

    /// Files the Hermes widget keeps between refreshes.
    static var hermesWidgetsDir: URL { container.appending(path: "hermes-widgets", directoryHint: .isDirectory) }

    /// Which APNs a token from this bundle belongs to. Builds from Xcode carry a
    /// development profile (sandbox); TestFlight and App Store builds have none (production).
    /// The app and the widget extension each read their own embedded profile.
    static let apnsEnvironment: String = {
        #if targetEnvironment(simulator)
        return "sandbox"
        #else
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let raw = try? Data(contentsOf: url),
              let text = String(data: raw, encoding: .isoLatin1),
              let start = text.range(of: "<?xml"),
              let end = text.range(of: "</plist>"),
              let plist = try? PropertyListSerialization.propertyList(from: Data(text[start.lowerBound..<end.upperBound].utf8), format: nil) as? [String: Any],
              let entitlements = plist["Entitlements"] as? [String: Any]
        else { return "production" }
        return entitlements["aps-environment"] as? String == "development" ? "sandbox" : "production"
        #endif
    }()

    // MARK: Closed here

    /// How long a mail closed in the app stays hidden while Logios catches up.
    /// Logios applies status requests within about a minute; after this the
    /// server is the truth again (a new reply can reopen a conversation).
    static let closedGrace: TimeInterval = 10 * 60
    private static let closedKey = "closedMails"

    /// Mails he closed in the app recently, id → when. Shared with the widget.
    static func closedMails(now: Date = .now) -> [String: Date] {
        let raw = defaults.dictionary(forKey: closedKey) as? [String: Double] ?? [:]
        return raw.mapValues { Date(timeIntervalSince1970: $0) }.filter { now.timeIntervalSince($0.value) < closedGrace }
    }

    static func saveClosedMails(_ closed: [String: Date]) {
        defaults.set(closed.mapValues(\.timeIntervalSince1970), forKey: closedKey)
    }

    static func saveSnapshot(_ data: Data) {
        try? FileManager.default.createDirectory(at: container, withIntermediateDirectories: true)
        try? data.write(to: snapshotFile, options: .atomic)
    }

    static func cachedSnapshot() -> Snapshot? {
        guard let data = try? Data(contentsOf: snapshotFile) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    static func fetchSnapshot(timeout: TimeInterval = 20) async throws -> (Snapshot, Data) {
        var req = URLRequest(url: server.appending(path: "api/snapshot"))
        Pairing.authorize(&req)
        req.timeoutInterval = timeout
        let (data, res) = try await URLSession.shared.data(for: req)
        if let http = res as? HTTPURLResponse, http.statusCode != 200 {
            if http.statusCode == 401 { throw URLError(.userAuthenticationRequired) }
            throw URLError(.badServerResponse)
        }
        return (try JSONDecoder().decode(Snapshot.self, from: data), data)
    }
}

extension Snapshot {
    /// Open mail that needs him, using Logios's own total when it has one.
    var needsCount: Int {
        let open = mails.filter { $0.bucket == .needs && $0.isOpen }.count
        let waiting = threads.filter { $0.status == .waiting && !$0.settled }.count
        return max(open, mailCounts?.needs ?? 0) + waiting
    }
}

#if canImport(ActivityKit)
/// A Hermes reply being written, shown on the Lock Screen and in the Dynamic Island.
/// The board moves it over APNs while the app is away, so the keys match `server/chatruns.mjs`.
struct HermesActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// What Hermes is doing ("Running a command"), nil while it writes.
        var activity: String?
        /// The tool behind that step ("terminal"), for its icon.
        var tool: String?
        /// Steps taken so far.
        var steps: Int?
        /// The last line of the reply so far; the lead of the answer once done.
        var preview: String
        var done: Bool
        var failed: Bool
        var stopped: Bool?
    }
    /// What he asked.
    var prompt: String
    var startedAt: Date
    /// The board's name for this reply, for Stop and to find the activity again.
    var runId: String?
    /// "Opus 5.5 · High", when he picked one.
    var model: String?
}
#endif
