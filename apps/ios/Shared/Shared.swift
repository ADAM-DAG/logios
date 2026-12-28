import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

/// Where the app and its widgets meet: the server address and the last snapshot.
enum Shared {
    // A self-signed release uses the installer's bundle ID on both targets.
    // The widget extension has the same ID with a .widgets suffix.
    static let group: String = {
        let bundle = Bundle.main
        let id = bundle.bundleIdentifier ?? "org.example.logios"
        let suffix = ".widgets"
        if bundle.bundleURL.pathExtension == "appex", id.hasSuffix(suffix) {
            return "group." + String(id.dropLast(suffix.count))
        }
        return "group." + id
    }()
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

    static func cache(_ pairing: Pairing) -> URL {
        container.appending(path: "Library/Caches/Logios", directoryHint: .isDirectory)
            .appending(path: pairing.scope, directoryHint: .isDirectory)
    }

    static func widgetDirectory(_ pairing: Pairing) -> URL {
        cache(pairing).appending(path: "hermes-widgets", directoryHint: .isDirectory)
    }

    static func widgetListFile(_ pairing: Pairing) -> URL {
        widgetDirectory(pairing).appending(path: "list.json")
    }

    /// Serialize only the short compare-and-write step across the app and WidgetKit.
    static func updateWidgetList(_ pairing: Pairing, _ update: (HermesWidgetList.Cache) -> Void) {
        guard pairing.current else { return }
        NSFileCoordinator().coordinate(writingItemAt: widgetListFile(pairing), options: [], error: nil) { file in
            update(HermesWidgetList.Cache(file: file))
        }
    }

    /// WidgetKit can immediately go offline after the app deletes a widget.
    static func forgetWidget(_ id: String, pairing: Pairing) {
        updateWidgetList(pairing) { cache in
            do {
                try writeCache(cache.removing(id), to: cache.file)
            } catch {
                // If the smaller list can't be saved, don't serve the old one.
                try? FileManager.default.removeItem(at: cache.file)
            }
        }
    }

    static func writeCache(_ data: Data, to file: URL) throws {
        // The fallback container may be in Application Support. Keep snapshots
        // and widget images out of device backups there as well.
        var directory = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try directory.setResourceValues(flags)
        try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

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
    private static func closedKey(_ pairing: Pairing) -> String { "closedMails." + pairing.scope }

    /// Mails he closed in the app recently, id → when. Shared with the widget.
    static func closedMails(now: Date = .now, pairing: Pairing = Pairing()) -> [String: Date] {
        let raw = defaults.dictionary(forKey: closedKey(pairing)) as? [String: Double] ?? [:]
        return raw.mapValues { Date(timeIntervalSince1970: $0) }.filter { now.timeIntervalSince($0.value) < closedGrace }
    }

    static func saveClosedMails(_ closed: [String: Date], pairing: Pairing) {
        defaults.set(closed.mapValues(\.timeIntervalSince1970), forKey: closedKey(pairing))
    }

    static func saveSnapshot(_ snapshot: Snapshot, pairing: Pairing) {
        // Never persist raw JSON, unknown fields or inline message bodies sent by an older server.
        var value = snapshot
        for index in value.mails.indices {
            value.mails[index].body = nil
            value.mails[index].messages = nil
            value.mails[index].loaded = nil
        }
        guard pairing.current, let data = try? JSONEncoder().encode(value) else { return }
        try? writeCache(data, to: cache(pairing).appending(path: "snapshot.json"))
    }

    static func cachedSnapshot(pairing: Pairing = Pairing(), maxAge: TimeInterval? = nil) -> Snapshot? {
        let file = cache(pairing).appending(path: "snapshot.json")
        if let maxAge {
            guard let modified = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate,
                  (0...maxAge).contains(Date().timeIntervalSince(modified)) else { return nil }
        }
        guard pairing.current, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    static func fetchSnapshot(pairing: Pairing, timeout: TimeInterval = 20) async throws -> Snapshot {
        let url = pairing.server.appending(path: "api/snapshot").appending(queryItems: [.init(name: "view", value: "phone")])
        var req = URLRequest(url: url)
        req.timeoutInterval = timeout
        let (data, res) = try await pairing.data(for: req)
        if let http = res as? HTTPURLResponse, http.statusCode != 200 {
            if http.statusCode == 401 { throw URLError(.userAuthenticationRequired) }
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Snapshot.self, from: data)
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
        /// Empty for compatibility with legacy servers. Never render this field.
        var preview: String
        var done: Bool
        var failed: Bool
        var stopped: Bool?
    }
    /// Keep older activities decodable. New activities omit the prompt and model.
    var prompt: String? = nil
    var scope: String? = nil
    var startedAt: Date
    /// The board's name for this reply, for Stop and to find the activity again.
    var runId: String?
    /// "Opus 5.5 · High", when he picked one.
    var model: String?
}
#endif
