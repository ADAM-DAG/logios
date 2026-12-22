import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// Widgets Hermes writes as HTML. The board renders each one to PNGs per size and
// scheme (`GET /api/widgets/<id>/image`); this shows the picture.

// MARK: - Board

/// The board's list of Hermes widgets.
struct HermesWidgetList: Codable, Sendable {
    struct Item: Codable, Sendable {
        var id: String
        var title: String
        var version: String?
        var ready: Bool?
    }
    struct Background: Codable, Sendable {
        var dark: String
        var light: String
    }
    var widgets: [Item]
    var background: Background?
}

enum HermesWidgets {
    private static var listFile: URL { Shared.hermesWidgetsDir.appending(path: "list.json") }

    static func fetchList(timeout: TimeInterval = 12) async throws -> HermesWidgetList {
        var req = URLRequest(url: Shared.server.appending(path: "api/widgets"))
        Pairing.authorize(&req)
        req.timeoutInterval = timeout
        let (data, res) = try await URLSession.shared.data(for: req)
        guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let list = try JSONDecoder().decode(HermesWidgetList.self, from: data)
        save(data, to: listFile)
        return list
    }

    static func cachedList() -> HermesWidgetList? {
        guard let data = try? Data(contentsOf: listFile) else { return nil }
        return try? JSONDecoder().decode(HermesWidgetList.self, from: data)
    }

    /// The list from the board, or the last one it sent.
    static func list() async -> HermesWidgetList? {
        if let fresh = try? await fetchList() { return fresh }
        return cachedList()
    }

    static func size(_ family: WidgetFamily) -> String {
        switch family {
        case .systemMedium: "medium"
        case .systemLarge: "large"
        default: "small"
        }
    }

    private static func imageFile(_ id: String, _ size: String, _ scheme: String) -> URL {
        Shared.hermesWidgetsDir.appending(path: "\(safe(id))-\(size)-\(scheme).png")
    }

    private static func versionFile(_ id: String, _ size: String) -> URL {
        Shared.hermesWidgetsDir.appending(path: "\(safe(id))-\(size).version")
    }

    private static func safe(_ id: String) -> String {
        String(id.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "_" })
    }

    static func cachedImages(_ id: String, _ family: WidgetFamily) -> (dark: UIImage, light: UIImage?)? {
        let size = size(family)
        guard let dark = UIImage(contentsOfFile: imageFile(id, size, "dark").path()) else { return nil }
        return (dark, UIImage(contentsOfFile: imageFile(id, size, "light").path()))
    }

    /// Downloads both schemes unless the cached pair already has this version.
    /// Returns false when the board couldn't give us a picture (not rendered yet, or offline).
    @discardableResult
    static func refreshImages(_ item: HermesWidgetList.Item, _ family: WidgetFamily) async -> Bool {
        let size = size(family)
        let cachedVersion = try? String(contentsOf: versionFile(item.id, size), encoding: .utf8)
        if let v = item.version, v == cachedVersion, cachedImages(item.id, family) != nil { return true }
        async let dark = fetchImage(item.id, size, "dark")
        async let light = fetchImage(item.id, size, "light")
        guard let d = await dark else { return false }
        let l = await light
        save(d, to: imageFile(item.id, size, "dark"))
        if let l { save(l, to: imageFile(item.id, size, "light")) }
        if let v = item.version, l != nil { save(Data(v.utf8), to: versionFile(item.id, size)) }
        return true
    }

    private static func fetchImage(_ id: String, _ size: String, _ scheme: String) async -> Data? {
        var comps = URLComponents(url: Shared.server.appending(path: "api/widgets/\(id)/image"), resolvingAgainstBaseURL: false)
        comps?.queryItems = [URLQueryItem(name: "family", value: size), URLQueryItem(name: "scheme", value: scheme)]
        guard let url = comps?.url else { return nil }
        var req = URLRequest(url: url)
        Pairing.authorize(&req)
        req.timeoutInterval = 12
        guard let (data, res) = try? await URLSession.shared.data(for: req),
              (res as? HTTPURLResponse)?.statusCode == 200,
              UIImage(data: data) != nil
        else { return nil }
        return data
    }

    private static func save(_ data: Data, to url: URL) {
        try? FileManager.default.createDirectory(at: Shared.hermesWidgetsDir, withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }

    /// Hands the extension's WidgetKit push token to the board, which pushes when a widget's HTML changes.
    static func registerPush(token: Data) async {
        struct Body: Encodable { var token: String; var env: String; var device: String }
        let device = await MainActor.run { UIDevice.current.name }
        var req = URLRequest(url: Shared.server.appending(path: "api/push/widgets/register"))
        Pairing.authorize(&req)
        req.httpMethod = "POST"
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONEncoder().encode(Body(
            token: token.map { String(format: "%02x", $0) }.joined(),
            env: Shared.apnsEnvironment,
            device: device
        ))
        _ = try? await URLSession.shared.data(for: req)
    }
}

// MARK: - Configuration

struct HermesWidgetEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Hermes widget"
    static let defaultQuery = HermesWidgetQuery()

    var id: String
    var title: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
}

struct HermesWidgetQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [HermesWidgetEntity] {
        let all = await all()
        return identifiers.map { id in all.first { $0.id == id } ?? HermesWidgetEntity(id: id, title: id) }
    }

    func suggestedEntities() async throws -> [HermesWidgetEntity] { await all() }

    func defaultResult() async -> HermesWidgetEntity? { await all().first }

    private func all() async -> [HermesWidgetEntity] {
        (await HermesWidgets.list())?.widgets.map { HermesWidgetEntity(id: $0.id, title: $0.title) } ?? []
    }
}

struct HermesWidgetIntent: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Hermes widget"
    static let description = IntentDescription("Pick which of Hermes's widgets to show.")

    @Parameter(title: "Widget")
    var widget: HermesWidgetEntity?

    init() {}
}

// MARK: - Timeline

struct HermesEntry: TimelineEntry {
    var date: Date
    var dark: UIImage?
    var light: UIImage?
    var darkBackground: Color
    var lightBackground: Color

    /// The card grey of the app's dark Home, and white in light.
    static let darkCard = Color(hex: "#1C1C1E")
    static let empty = HermesEntry(date: .now, dark: nil, light: nil, darkBackground: darkCard, lightBackground: .white)
}

struct HermesProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> HermesEntry {
        cached(id: HermesWidgets.cachedList()?.widgets.first?.id, context.family) ?? .empty
    }

    func snapshot(for configuration: HermesWidgetIntent, in context: Context) async -> HermesEntry {
        let id = configuration.widget?.id ?? HermesWidgets.cachedList()?.widgets.first?.id
        if let e = cached(id: id, context.family) { return e }
        return await fresh(configuration, context.family)
    }

    func timeline(for configuration: HermesWidgetIntent, in context: Context) async -> Timeline<HermesEntry> {
        let e = await fresh(configuration, context.family)
        return Timeline(entries: [e], policy: .after(.now.addingTimeInterval(30 * 60)))
    }

    /// Asks the board, falling back to the pictures we kept.
    private func fresh(_ configuration: HermesWidgetIntent, _ family: WidgetFamily) async -> HermesEntry {
        let list = await HermesWidgets.list()
        let id = configuration.widget?.id ?? list?.widgets.first?.id
        guard let id else { return .empty }
        if let item = list?.widgets.first(where: { $0.id == id }) {
            await HermesWidgets.refreshImages(item, family)
        }
        return cached(id: id, family, list: list) ?? .empty
    }

    private func cached(id: String?, _ family: WidgetFamily, list: HermesWidgetList? = nil) -> HermesEntry? {
        guard let id, let images = HermesWidgets.cachedImages(id, family) else { return nil }
        let bg = (list ?? HermesWidgets.cachedList())?.background
        return HermesEntry(
            date: .now,
            dark: images.dark,
            light: images.light,
            darkBackground: bg.map { Color(hex: $0.dark) } ?? HermesEntry.darkCard,
            lightBackground: bg.map { Color(hex: $0.light) } ?? .white
        )
    }
}

// MARK: - Push

struct HermesPushHandler: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        let token = pushInfo.token
        Task { await HermesWidgets.registerPush(token: token) }
    }
}

// MARK: - Widget

struct HermesWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "HermesWidget", intent: HermesWidgetIntent.self, provider: HermesProvider()) { entry in
            HermesWidgetView(entry: entry)
                .widgetURL(URL(string: "logios://hermes"))
        }
        .configurationDisplayName("Hermes")
        .description("A widget Hermes made for you.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
        .pushHandler(HermesPushHandler.self)
    }
}

struct HermesWidgetView: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode
    var entry: HermesEntry

    var body: some View {
        // Tinted and clear Home Screens draw on glass, so they get the dark picture:
        // its light ink on the dark grey reads there, a white card would not.
        let dark = scheme == .dark || mode != .fullColor
        if let image = (dark ? entry.dark : entry.light) ?? entry.dark {
            Image(uiImage: image)
                .resizable()
                .widgetAccentedRenderingMode(.accentedDesaturated)
                .scaledToFill()
                .containerBackground(dark ? entry.darkBackground : entry.lightBackground, for: .widget)
        } else {
            HermesEmptyView()
                .containerBackground(dark ? entry.darkBackground : entry.lightBackground, for: .widget)
        }
    }
}

/// Nothing to show yet: the board has no widget, or hasn't rendered it.
struct HermesEmptyView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LogiosMark(size: 18)
            Spacer(minLength: 8)
            Text("Ask Hermes for a widget.")
                .font(.subheadline)
                .foregroundStyle(Palette.t2)
                .lineLimit(3)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(16)
    }
}
