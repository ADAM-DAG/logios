import Foundation

/// A QR payload, never a clickable URL or a reusable login.
struct PhoneInvitation {
    let server: URL
    let code: String

    init?(_ payload: String) {
        guard payload.utf8.count <= 350,
              let match = payload.wholeMatch(of: /logios-pair:1\|(https:\/\/[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net:8444)\|([a-f0-9]{64})/),
              let url = URL(string: String(match.1)) else { return nil }
        server = url
        code = String(match.2)
    }
}
