import AppIntents
import Foundation

/// Stop from the Live Activity. The board ends the run; the app hears it on its stream.
struct StopHermesIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Stop Hermes"
    static let isDiscoverable = false

    @Parameter(title: "Reply") var runId: String

    init() {}
    init(runId: String) { self.runId = runId }

    func perform() async throws -> some IntentResult {
        var req = URLRequest(url: Shared.server.appending(path: "api/chat/runs/\(runId)/stop"))
        Pairing.authorize(&req)
        req.httpMethod = "POST"
        req.timeoutInterval = 10
        _ = try? await URLSession.shared.data(for: req)
        return .result()
    }
}
