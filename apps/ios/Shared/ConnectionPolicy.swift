import CryptoKit
import Foundation

/// No discovery, redirects, user info, alternate ports or cookies on a paired request.
enum ConnectionPolicy {
    static func accepts(_ url: URL, server: URL) -> Bool {
        guard server.scheme == "https", server.host?.isEmpty == false,
              server.user == nil, server.password == nil, server.query == nil, server.fragment == nil,
              ["", "/"].contains(server.path),
              url.scheme == server.scheme, url.host == server.host, url.port == server.port,
              url.user == nil, url.password == nil, url.fragment == nil else { return false }
        let path = url.path(percentEncoded: true)
        guard path.hasPrefix("/api/"), !path.contains("%"), !path.contains("//") else { return false }
        return path.dropFirst(5).split(separator: "/", omittingEmptySubsequences: false).allSatisfy {
            !$0.isEmpty && $0 != "." && $0 != ".." && $0.wholeMatch(of: /[A-Za-z0-9._-]+/) != nil
        }
    }

    /// A new server or pairing starts a new local archive, even at the same address.
    static func scope(server: URL, token: String) -> String {
        let value = "logios-storage-v1\n\(server.absoluteString)\n\(token)"
        return SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static let contentPolicy = """
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'">
    <meta name="referrer" content="no-referrer">
    """

    static func externalLink(_ url: URL) -> Bool {
        ["https", "http"].contains(url.scheme) && url.host?.isEmpty == false &&
            url.user == nil && url.password == nil
    }
}
