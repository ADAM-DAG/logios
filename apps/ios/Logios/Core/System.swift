import ActivityKit
import Foundation
import UIKit

/// Every press is felt. Shared controls call these; so do store actions.
@MainActor
enum Haptics {
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let notify = UINotificationFeedbackGenerator()
    private static let select = UISelectionFeedbackGenerator()

    static func tap() { light.impactOccurred(intensity: 0.7) }
    static func press() { soft.impactOccurred(intensity: 0.55) }
    static func selection() { select.selectionChanged() }
    static func success() { notify.notificationOccurred(.success) }
    static func error() { notify.notificationOccurred(.error) }
}

/// Keeps a Hermes reply streaming for a while after the app leaves the screen.
@MainActor
enum BackgroundTask {
    /// `expired` runs when iOS wants the time back, just before the app is suspended.
    static func begin(expired: @escaping @MainActor () -> Void = {}) -> UIBackgroundTaskIdentifier {
        var id = UIBackgroundTaskIdentifier.invalid
        id = UIApplication.shared.beginBackgroundTask(withName: "hermes-reply") {
            MainActor.assumeIsolated {
                expired()
                UIApplication.shared.endBackgroundTask(id)
            }
        }
        return id
    }

    static func end(_ id: UIBackgroundTaskIdentifier) {
        if id != .invalid { UIApplication.shared.endBackgroundTask(id) }
    }
}

/// The Live Activity for a running Hermes reply. The app moves it while it is
/// listening; the board moves it over APNs while the app is away.
@MainActor
enum HermesLive {
    private static var lastUpdate: [String: Date] = [:]

    static func start(prompt: String, runId: String, model: String?) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = HermesActivityAttributes(prompt: String(prompt.prefix(160)), startedAt: .now, runId: runId, model: model)
        let state = HermesActivityAttributes.ContentState(activity: nil, tool: nil, steps: 0, preview: "", done: false, failed: false, stopped: false)
        guard let activity = try? Activity.request(attributes: attributes, content: .init(state: state, staleDate: nil), pushType: .token) else { return }
        let env = Push.environment
        Task.detached {
            for await token in activity.pushTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                await API.attachActivity(runId, token: hex, env: env)
            }
        }
    }

    static func update(_ runId: String, message m: ChatMessage) {
        guard Date().timeIntervalSince(lastUpdate[runId] ?? .distantPast) > 1.0 else { return }
        lastUpdate[runId] = .now
        let state = HermesActivityAttributes.ContentState(activity: m.activity, tool: m.tool, steps: m.steps ?? 0, preview: preview(m.text, done: false), done: false, failed: false, stopped: false)
        Task.detached { await find(runId)?.update(.init(state: state, staleDate: nil)) }
    }

    /// The end. When he isn't looking, the island opens with the answer first.
    static func end(_ runId: String, message m: ChatMessage, stopped: Bool) {
        lastUpdate[runId] = nil
        let state = HermesActivityAttributes.ContentState(activity: nil, tool: nil, steps: m.steps ?? 0, preview: preview(m.text, done: true), done: true, failed: m.error, stopped: stopped)
        let away = UIApplication.shared.applicationState != .active && !stopped
        let body = m.error ? "Hermes couldn't finish." : (state.preview.isEmpty ? "Reply ready." : state.preview)
        Task.detached {
            guard let activity = find(runId) else { return }
            if away {
                await activity.update(.init(state: state, staleDate: nil), alertConfiguration: AlertConfiguration(title: "Hermes", body: "\(body)", sound: .default))
            }
            await activity.end(.init(state: state, staleDate: nil), dismissalPolicy: stopped ? .immediate : .after(.now + 15 * 60))
        }
    }

    #if DEBUG
    /// logios://islanddemo: a made-up reply that works, writes and finishes, to look at the island.
    static func demo() {
        let id = "demo-\(UUID().uuidString.lowercased())"
        let attributes = HermesActivityAttributes(prompt: "What needs me in my inbox?", startedAt: .now.addingTimeInterval(-74), runId: id, model: "Opus 5.5 · High")
        nonisolated func state(_ a: String?, _ tool: String?, _ steps: Int, _ preview: String, done: Bool = false) -> ActivityContent<HermesActivityAttributes.ContentState> {
            .init(state: .init(activity: a, tool: tool, steps: steps, preview: preview, done: done, failed: false, stopped: false), staleDate: nil)
        }
        Task.detached {
            for old in Activity<HermesActivityAttributes>.activities { await old.end(nil, dismissalPolicy: .immediate) }
            guard let activity = try? Activity.request(attributes: attributes, content: state("Running a command", "terminal", 3, "Two people are waiting on you; the rest can wait.")) else { return }
            try? await Task.sleep(for: .seconds(30))
            await activity.update(state(nil, nil, 3, "Sanne asks whether Thursday still works for the demo."))
            try? await Task.sleep(for: .seconds(12))
            await activity.end(state(nil, nil, 3, "Two mails need you: Sanne wants a yes on Thursday's demo, and the accountant needs last quarter's receipts.", done: true), dismissalPolicy: .after(.now + 120))
        }
    }
    #endif

    nonisolated private static func find(_ runId: String) -> Activity<HermesActivityAttributes>? {
        Activity<HermesActivityAttributes>.activities.first { $0.attributes.runId == runId }
    }

    /// The last line while writing, the lead of the answer once done; Markdown symbols stripped.
    /// The board does the same in `server/chatruns.mjs`.
    static func preview(_ text: String, done: Bool) -> String {
        let lines = text.split(separator: "\n")
            .map { line in
                line.replacingOccurrences(of: #"[*_`#>]"#, with: "", options: .regularExpression)
                    .replacingOccurrences(of: #"^\s*(?:[-•]|\d+\.)\s*"#, with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespaces)
            }
            .filter { !$0.isEmpty }
        guard let line = done ? lines.first : lines.last else { return "" }
        return done ? String(line.prefix(180)) : String(line.suffix(180))
    }
}

/// Sheets and covers sit above the tabs and Hermes. A tap that goes somewhere
/// else closes them first; SwiftUI sees the dismissal and resets its bindings.
@MainActor
enum Presentation {
    static func dismissAll() {
        for scene in UIApplication.shared.connectedScenes {
            guard let windows = (scene as? UIWindowScene)?.windows else { continue }
            for window in windows where window.rootViewController?.presentedViewController != nil {
                window.rootViewController?.dismiss(animated: true)
            }
        }
    }
}
