import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// Widgets Hermes writes as HTML. The board renders each one to PNGs per size and
// scheme (`GET /api/widgets/<id>/image`); this shows the picture.

// MARK: - Board

struct HermesWidgets {
    private let pairing = Pairing()
    private var directory: URL { Shared.widgetDirectory(pairing) }

    func fetchList(timeout: TimeInterval = 12) async throws -> HermesWidgetList {
        let cache = HermesWidgetList.Cache(file: Shared.widgetListFile(pairing))
        var req = URLRequest(url: pairing.server.appending(path: "api/widgets"))
        req.timeoutInterval = timeout
        let (data, res) = try await pairing.data(for: req)
        guard (res as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let list = try JSONDecoder().decode(HermesWidgetList.self, from: data)
        let dataToSave = try JSONEncoder().encode(list)
        var accepted = false
        Shared.updateWidgetList(pairing) { latest in
            guard cache.matches(latest) else { return }
            save(dataToSave, to: latest.file)
            accepted = true
        }
        guard accepted else { throw URLError(.cancelled) }
        return list
    }

    func cachedList() -> HermesWidgetList? {
        guard pairing.current else { return nil }
        return HermesWidgetList.Cache(file: Shared.widgetListFile(pairing)).list
    }

    /// The list from the board, or the last one it sent.
    func list() async -> HermesWidgetList? {
        if let fresh = try? await fetchList() { return fresh }
        return cachedList()
    }

    func size(_ family: WidgetFamily) -> String {
        switch family {
        case .systemMedium: "medium"
        case .systemLarge: "large"
        default: "small"
        }
    }

    func cachedImages(_ item: HermesWidgetList.Item, _ family: WidgetFamily) -> (dark: UIImage, light: UIImage?)? {
        guard pairing.current, let pair = item.cachedImages(in: directory, size: size(family)),
              let dark = UIImage(data: pair.dark) else { return nil }
        return (dark, UIImage(data: pair.light))
    }

    /// Use a fresh dark picture for both schemes if the new light picture isn't ready.
    func images(_ item: HermesWidgetList.Item, _ family: WidgetFamily) async -> (dark: UIImage, light: UIImage?)? {
        guard item.ready != false else { return nil }
        if let cached = cachedImages(item, family) { return cached }
        let size = size(family)
        async let dark = fetchImage(item.id, size, "dark")
        async let light = fetchImage(item.id, size, "light")
        let (d, l) = await (dark, light)
        guard pairing.current, let d, let darkImage = UIImage(data: d) else { return nil }
        if let latest = cachedList() {
            guard let current = latest.selected(item.id), current.version == item.version,
                  current.ready != false else { return nil }
        }
        let lightImage = l.flatMap { UIImage(data: $0) }
        if let version = item.version, let l, lightImage != nil {
            let pair = HermesWidgetList.Pictures(id: item.id, version: version, dark: d, light: l)
            if let data = try? PropertyListEncoder().encode(pair) {
                save(data, to: item.pictureFile(in: directory, size: size))
            }
        }
        return (darkImage, lightImage)
    }

    private func fetchImage(_ id: String, _ size: String, _ scheme: String) async -> Data? {
        var comps = URLComponents(url: pairing.server.appending(path: "api/widgets/\(id)/image"), resolvingAgainstBaseURL: false)
        comps?.queryItems = [URLQueryItem(name: "family", value: size), URLQueryItem(name: "scheme", value: scheme)]
        guard let url = comps?.url else { return nil }
        var req = URLRequest(url: url)
        req.timeoutInterval = 12
        guard let (data, res) = try? await pairing.data(for: req),
              (res as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return data
    }

    private func save(_ data: Data, to url: URL) {
        guard pairing.current else { return }
        try? Shared.writeCache(data, to: url)
    }

    /// Hands the extension's WidgetKit push token to the board, which pushes when a widget's HTML changes.
    func registerPush(token: Data) async {
        struct Body: Encodable { var token: String; var env: String }
        var req = URLRequest(url: pairing.server.appending(path: "api/push/widgets/register"))
        req.httpMethod = "POST"
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONEncoder().encode(Body(
            token: token.map { String(format: "%02x", $0) }.joined(),
            env: Shared.apnsEnvironment
        ))
        _ = try? await pairing.data(for: req)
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
        (await HermesWidgets().list())?.widgets.map { HermesWidgetEntity(id: $0.id, title: $0.title) } ?? []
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
        .empty
    }

    func snapshot(for configuration: HermesWidgetIntent, in context: Context) async -> HermesEntry {
        let widgets = HermesWidgets()
        if let list = widgets.cachedList(), let item = list.selected(configuration.widget?.id),
           let images = widgets.cachedImages(item, context.family) {
            return entry(images, list.background)
        }
        return await fresh(configuration, context.family)
    }

    func timeline(for configuration: HermesWidgetIntent, in context: Context) async -> Timeline<HermesEntry> {
        let e = await fresh(configuration, context.family)
        return Timeline(entries: [e], policy: .after(.now.addingTimeInterval(30 * 60)))
    }

    /// Only a widget still in the latest list may use cached images.
    private func fresh(_ configuration: HermesWidgetIntent, _ family: WidgetFamily) async -> HermesEntry {
        let widgets = HermesWidgets()
        guard let list = await widgets.list(), let item = list.selected(configuration.widget?.id),
              let images = await widgets.images(item, family) else { return .empty }
        return entry(images, list.background)
    }

    private func entry(_ images: (dark: UIImage, light: UIImage?), _ bg: HermesWidgetList.Background?) -> HermesEntry {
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
        Task { await HermesWidgets().registerPush(token: token) }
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
