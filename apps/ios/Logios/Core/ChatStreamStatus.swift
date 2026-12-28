/// A proxy failure can leave the original run alive. Reattach by run ID
/// without replaying the prompt or a one-time approval.
enum ChatStreamStatus {
    static func canResume(_ status: Int) -> Bool {
        switch status {
        case 408, 425, 429, 500, 502, 503, 504: true
        default: false
        }
    }
}
