import Observation
import SwiftUI
import UIKit
import WidgetKit

// Hermes's widgets on the app's own Home. The board keeps the widgets, renders
// each one to PNGs, and stores which sit on Home in what order and size; the
// app shows the pictures and edits the layout.

/// The three sizes the board renders, in points (the PNGs are 3x).
enum WidgetSize: String, Codable, CaseIterable, Identifiable, Hashable, Sendable {
    case small, medium, large

    var id: String { rawValue }
    var title: String { rawValue.capitalized }

    /// The picture's aspect, width over height.
    var aspect: CGFloat {
        switch self {
        case .small: 1
        case .medium: 364.0 / 170.0
        case .large: 364.0 / 382.0
        }
    }

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = WidgetSize(rawValue: raw) ?? .medium
    }
}

struct BoardWidget: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var title: String
    var updatedAt: Double?
    var version: String?
    var ready: Bool?
    var error: String?
    var createdAt: Double?
}

/// One place on Home.
struct HomeSlot: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var size: WidgetSize
}

/// `GET /api/widgets`.
struct WidgetBoardState: Codable, Sendable {
    var widgets: [BoardWidget]
    var home: [HomeSlot]
}

/// A widget Hermes is making or changing. Kept between launches, so a run that
/// outlives the app still shows its placeholder when it comes back.
struct WidgetRun: Codable, Identifiable, Hashable, Sendable {
    var id: String
    var text: String
    /// The widget being changed; nil makes a new one.
    var widget: String?
    var size: WidgetSize
    var startedAt: Date = .now
    var activity: String?
}

/// Hermes's widgets on Home: the list, the layout, the pictures and the runs.
/// Every layout change shows at once and is saved right away.
@MainActor @Observable
final class WidgetBoard {
    private let api = API()
    private var sizesKey: String { "widgetLastSizes." + api.pairing.scope }

    func disconnect() {
        saveChain?.cancel()
        for task in follows.values { task.cancel() }
    }

    var widgets: [BoardWidget] = [] {
        didSet {
            let remaining = Set(widgets.map(\.id))
            for old in oldValue where !remaining.contains(old.id) { forgetPictures(old.id) }
        }
    }
    var home: [HomeSlot] = []
    var runs: [WidgetRun] = [] {
        didSet { saveRuns(runs) }
    }
    var editing = false
    /// A tile is under a finger being moved; Home doesn't scroll meanwhile.
    var dragging = false
    /// The widget a run just put on Home, for Home to bring into view.
    var landed: String?
    /// The app's appearance (dark, set in Info.plist); the pictures follow it.
    var dark = true
    /// Pictures by `id-size-scheme`, the newest version that has arrived.
    private(set) var images: [String: UIImage] = [:]

    @ObservationIgnored weak var store: AppStore?
    /// The size each widget had when it came off Home.
    @ObservationIgnored private var lastSizes: [String: WidgetSize] = [:] {
        didSet { UserDefaults.standard.set(lastSizes.mapValues(\.rawValue), forKey: sizesKey) }
    }
    /// Bumped by every local layout change, so an older answer from the board never undoes it.
    @ObservationIgnored private var revision = 0
    @ObservationIgnored private var saving = 0
    @ObservationIgnored private var saveChain: Task<Void, Never>?
    @ObservationIgnored private var follows: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var loadedVersions: [String: String] = [:]
    @ObservationIgnored private var imageLoads: [String: String] = [:]
    @ObservationIgnored private var finishing: Set<String> = []

    init() {
        guard api.pairing.current else { return }
        let raw = UserDefaults.standard.dictionary(forKey: sizesKey) as? [String: String] ?? [:]
        lastSizes = raw.compactMapValues { WidgetSize(rawValue: $0) }
        if let data = try? Data(contentsOf: stateFile), let cached = try? JSONDecoder().decode(WidgetBoardState.self, from: data) {
            widgets = cached.widgets
            home = cached.home
        }
        runs = loadRuns()
    }

    var scheme: String { dark ? "dark" : "light" }

    func widget(_ id: String) -> BoardWidget? { widgets.first { $0.id == id } }
    func slot(_ id: String) -> HomeSlot? { home.first { $0.id == id } }

    /// Made, but not on Home.
    var hidden: [BoardWidget] {
        let on = Set(home.map(\.id))
        return widgets.filter { !on.contains($0.id) }.sorted { ($0.updatedAt ?? 0) > ($1.updatedAt ?? 0) }
    }

    /// Runs making a new widget; those changing one show on that widget's tile.
    var newRuns: [WidgetRun] {
        runs.filter { r in r.widget.map { slot($0) == nil } ?? true }
    }

    func run(changing id: String) -> WidgetRun? { runs.first { $0.widget == id } }

    // MARK: Sync

    func refresh() async {
        let rev = revision
        guard let state = try? await api.widgets() else { return }
        withAnimation(Motion.smooth) {
            if widgets != state.widgets { widgets = state.widgets }
            if rev == revision, saving == 0, home != state.home { home = state.home }
        }
        cache()
    }

    private func cache() {
        let state = WidgetBoardState(widgets: widgets, home: home)
        guard let data = try? JSONEncoder().encode(state) else { return }
        try? Shared.writeCache(data, to: stateFile)
    }

    // MARK: Layout

    func setEditing(_ on: Bool) {
        guard on != editing else { return }
        if on { Haptics.press() } else { Haptics.tap() }
        withAnimation(Motion.smooth) { editing = on }
    }

    /// While dragging: moves without saving. `commit()` saves when the finger lifts.
    func move(_ id: String, to index: Int) {
        guard let from = home.firstIndex(where: { $0.id == id }), from != index, home.indices.contains(index) else { return }
        revision += 1
        Haptics.selection()
        withAnimation(Motion.snappy) {
            let slot = home.remove(at: from)
            home.insert(slot, at: index)
        }
    }

    func commit() { save() }

    func resize(_ id: String, _ size: WidgetSize) {
        guard let i = home.firstIndex(where: { $0.id == id }), home[i].size != size else { return }
        Haptics.selection()
        withAnimation(Motion.smooth) { home[i].size = size }
        save()
    }

    func remove(_ id: String) {
        let before = home
        guard let gone = slot(id) else { return }
        lastSizes[id] = gone.size
        Haptics.tap()
        withAnimation(Motion.smooth) { home.removeAll { $0.id == id } }
        save()
        store?.show("Removed from Home") { [weak self] in
            guard let self else { return }
            withAnimation(Motion.smooth) { self.home = before }
            self.save()
        }
    }

    /// Back on Home at the end, at the size it had there.
    func add(_ id: String) {
        guard slot(id) == nil, widget(id) != nil else { return }
        Haptics.tap()
        withAnimation(Motion.smooth) { home.append(HomeSlot(id: id, size: lastSizes[id] ?? .medium)) }
        save()
    }

    func delete(_ id: String) {
        guard let w = widget(id) else { return }
        revision += 1
        Haptics.tap()
        withAnimation(Motion.smooth) {
            home.removeAll { $0.id == id }
            widgets.removeAll { $0.id == id }
        }
        cache()
        Task {
            do {
                try await api.deleteWidget(id)
                Shared.forgetWidget(id, pairing: api.pairing)
                WidgetCenter.shared.reloadTimelines(ofKind: "HermesWidget")
                store?.show("\(w.title) deleted")
            } catch {
                Haptics.error()
                store?.show("The board kept \(w.title): \(error.localizedDescription)")
                await refresh()
            }
        }
    }

    /// Saves Home as it is now. Saves go out one after another, so the last change wins.
    private func save() {
        revision += 1
        let rev = revision
        let items = home
        saving += 1
        cache()
        let previous = saveChain
        saveChain = Task {
            await previous?.value
            var failed = false
            do {
                let saved = try await api.saveHome(items)
                if rev == revision, saved != home { withAnimation(Motion.smooth) { home = saved } }
            } catch {
                failed = true
                Haptics.error()
                store?.show("Home wasn't saved: \(error.localizedDescription)")
            }
            saving -= 1
            if failed, rev == revision { await refresh() }
        }
    }

    // MARK: Pictures

    private func key(_ id: String, _ size: WidgetSize, _ scheme: String) -> String { "\(id)-\(size.rawValue)-\(scheme)" }

    /// The newest picture that has arrived; an older version stays up while a new one loads.
    func image(_ id: String, _ size: WidgetSize) -> UIImage? { images[key(id, size, scheme)] }

    private func forgetPictures(_ id: String) {
        for size in WidgetSize.allCases {
            for scheme in ["dark", "light"] {
                let k = key(id, size, scheme)
                imageLoads[k] = nil
                loadedVersions[k] = nil
                images[k] = nil
            }
        }
    }

    func loadImage(_ id: String, _ size: WidgetSize, version known: String? = nil) async {
        // A completed run can preload a picture just before its widget lands on Home.
        guard known != nil || widget(id) != nil else { return }
        let scheme = scheme
        let k = key(id, size, scheme)
        let version = known ?? widget(id)?.version ?? "0"
        // Share a load only for the same version. An edit supersedes an older request.
        guard loadedVersions[k] != version, imageLoads[k] != version else { return }
        imageLoads[k] = version
        defer { if imageLoads[k] == version { imageLoads[k] = nil } }
        let file = dir.appending(path: "\(Self.safe(k))-\(Self.safe(version)).png")
        if let img = UIImage(contentsOfFile: file.path(percentEncoded: false)) {
            images[k] = img
            loadedVersions[k] = version
            return
        }
        guard let data = await api.widgetImage(id, size: size, scheme: scheme, version: version),
              imageLoads[k] == version,
              let img = UIImage(data: data)
        else { return }
        withAnimation(.easeOut(duration: 0.2)) { images[k] = img }
        loadedVersions[k] = version
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        // One version per picture on disk.
        let prefix = Self.safe(k) + "-"
        if let old = try? FileManager.default.contentsOfDirectory(atPath: dir.path(percentEncoded: false)) {
            for name in old where name.hasPrefix(prefix) && name.hasSuffix(".png") {
                try? FileManager.default.removeItem(at: dir.appending(path: name))
            }
        }
        try? Shared.writeCache(data, to: file)
    }

    // MARK: Hermes

    /// Hermes makes a widget (or changes `widget`). Takes a minute or three; Home
    /// shows a placeholder meanwhile and the board puts a new one at the end of Home.
    func ask(_ raw: String, widget: String? = nil) {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        Haptics.tap()
        let size = widget.flatMap { slot($0)?.size } ?? .medium
        let run = WidgetRun(id: "widget-\(UUID().uuidString.lowercased())", text: text, widget: widget, size: size)
        withAnimation(Motion.smooth) { runs.append(run) }
        Task {
            do {
                try await api.askWidget(text, id: run.id, widget: widget, size: widget == nil ? nil : size)
                follow(run.id)
            } catch {
                withAnimation(Motion.smooth) { runs.removeAll { $0.id == run.id } }
                Haptics.error()
                store?.show("Hermes didn't take it: \(error.localizedDescription)")
            }
        }
    }

    /// Picks the runs up again after the app was away.
    func resumeRuns() {
        for r in runs where follows[r.id] == nil { follow(r.id) }
    }

    private func follow(_ id: String) {
        follows[id]?.cancel()
        follows[id] = Task {
            var attempt = 0
            while !Task.isCancelled {
                do {
                    for try await event in api.followReply(id) {
                        attempt = 0
                        switch event {
                        case .state(let s):
                            setActivity(id, s.activity)
                            if s.done { await finish(id, text: s.text, failed: s.failed); return }
                        case .activity(let label, _):
                            setActivity(id, label)
                        case .delta:
                            setActivity(id, "Writing")
                        case .error(let message):
                            await finish(id, text: message, failed: true)
                            return
                        case .done(let s):
                            await finish(id, text: s?.text ?? "", failed: s?.failed ?? false)
                            return
                        case .beat:
                            break
                        }
                    }
                } catch is API.RunGone {
                    // The board restarted; whatever Hermes finished is on the board.
                    await finish(id, text: "", failed: false)
                    return
                } catch {
                    if Task.isCancelled { return }
                }
                attempt += 1
                // Keep the placeholder; the next return to the app tries again.
                guard attempt <= 4 else { follows[id] = nil; return }
                try? await Task.sleep(for: .seconds(Double(attempt) * 2))
            }
        }
    }

    private func setActivity(_ id: String, _ label: String?) {
        guard let i = runs.firstIndex(where: { $0.id == id }), runs[i].activity != label else { return }
        runs[i].activity = label
    }

    /// The board says a run ended (its push arrived). Finishes it here too, in
    /// case this app lost the run's stream.
    func runEnded(_ id: String, text: String, failed: Bool) {
        guard runs.contains(where: { $0.id == id }) else { return }
        follows[id]?.cancel()
        Task { await finish(id, text: text, failed: failed) }
    }

    /// The run is over: the widget it made or changed takes the placeholder's
    /// place in one move, its picture already loaded, and the grid reflows.
    /// The board's push says it's ready; a toast only when pushes are off.
    private func finish(_ id: String, text: String, failed: Bool) async {
        guard finishing.insert(id).inserted else { return }
        defer { finishing.remove(id) }
        follows[id] = nil
        let run = runs.first { $0.id == id }
        let rev = revision
        let state = try? await api.widgets()
        var landedID: String?
        if let state {
            let before = Set(home.map(\.id))
            let landedSlot = state.home.first { !before.contains($0.id) }
                ?? run?.widget.flatMap { w in state.home.first { $0.id == w } }
            if let landedSlot, let w = state.widgets.first(where: { $0.id == landedSlot.id }), w.ready != false {
                await loadImage(w.id, landedSlot.size, version: w.version ?? "0")
            }
            landedID = landedSlot?.id
        }
        withAnimation(Motion.smooth) {
            if let state {
                if widgets != state.widgets { widgets = state.widgets }
                if rev == revision, saving == 0, home != state.home { home = state.home }
            }
            runs.removeAll { $0.id == id }
        }
        if state != nil { cache() }
        if let landedID, !failed { landed = landedID }
        WidgetCenter.shared.reloadTimelines(ofKind: "HermesWidget")
        if failed { Haptics.error() } else { Haptics.success() }
        guard await !Push.alertsAllowed() else { return }
        let line = Self.oneLine(text)
        if failed {
            store?.show(line.isEmpty ? "Hermes couldn't make the widget." : line)
        } else if !line.isEmpty {
            // Long enough to read Hermes's sentence or two.
            store?.show(line, seconds: 7)
        }
    }

    /// Hermes's answer as plain text for a toast.
    static func oneLine(_ text: String) -> String {
        text.replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: "`", with: "")
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    // MARK: Files

    private var dir: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "home-widgets", directoryHint: .isDirectory)
            .appending(path: api.pairing.scope, directoryHint: .isDirectory)
    }
    private var stateFile: URL { dir.appending(path: "board.json") }
    private var runsFile: URL { dir.appending(path: "runs.json") }

    private static func safe(_ s: String) -> String {
        String(s.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "_" })
    }

    private func loadRuns() -> [WidgetRun] {
        guard let data = try? Data(contentsOf: runsFile),
              let list = try? JSONDecoder().decode([WidgetRun].self, from: data)
        else { return [] }
        // Hermes takes minutes, not hours; anything older was lost.
        return list.filter { Date().timeIntervalSince($0.startedAt) < 30 * 60 }
    }

    private func saveRuns(_ runs: [WidgetRun]) {
        if let data = try? JSONEncoder().encode(runs) { try? Shared.writeCache(data, to: runsFile) }
    }
}
