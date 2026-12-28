import AppIntents
import Foundation

/// Stop from the Live Activity. The board ends the run; the app hears it on its stream.
struct StopHermesIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Stop Hermes"
    static let isDiscoverable = false

    @Parameter(title: "Reply") var runId: String

    @Parameter(title: "Pairing") var scope: String

    init() {}
    init(runId: String, scope: String) { self.runId = runId; self.scope = scope }

    func perform() async throws -> some IntentResult {
        let pairing = Pairing()
        guard pairing.scope == scope, UUID(uuidString: runId) != nil else { return .result() }
        var req = URLRequest(url: pairing.server.appending(path: "api/chat/runs/\(runId)/stop"))
        req.httpMethod = "POST"
        req.timeoutInterval = 10
        _ = try? await pairing.data(for: req)
        return .result()
    }
}
