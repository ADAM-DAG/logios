import Foundation
import Security

struct Pairing: Sendable {
    let server: URL
    let scope: String

    init() {
        let server = Shared.server
        self.server = server
        self.scope = Self.activeToken(for: server).map { ConnectionPolicy.scope(server: server, token: $0) } ?? "unpaired"
    }

    var current: Bool { scope != "unpaired" && server == Shared.server && scope == Pairing().scope }

    private static func query(_ server: URL) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrAccessGroup as String: Shared.group,
         kSecAttrService as String: "Logios",
         kSecAttrAccount as String: server.absoluteString]
    }

    static var token: String? { activeToken(for: Shared.server) }

    // Keep offline caches available through outages. A rejected credential
    // must stop both the app and its extension from serving that cache.
    private static func activeToken(for server: URL) -> String? {
        guard let token = token(for: server) else { return nil }
        let scope = ConnectionPolicy.scope(server: server, token: token)
        return Shared.defaults.bool(forKey: "rejected." + scope) ? nil : token
    }

    private static func token(for server: URL) -> String? {
        var request = query(server)
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // Only this transport sees credentials, including for widgets and SSE.
    // Reuse connections without the shared keychain, cookies or disk URL cache.
    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCredentialStorage = nil
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.tlsMinimumSupportedProtocolVersion = .TLSv12
        return URLSession(configuration: configuration, delegate: DirectConnection(), delegateQueue: nil)
    }()

    private func authorized(_ request: URLRequest) throws -> URLRequest {
        guard let url = request.url, ConnectionPolicy.accepts(url, server: server),
              server == Shared.server, let token = Self.activeToken(for: server),
              ConnectionPolicy.scope(server: server, token: token) == scope else {
            throw URLError(.userAuthenticationRequired)
        }
        var request = request
        request.httpShouldHandleCookies = false
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        return request
    }

    private func check(_ response: URLResponse, for request: URLRequest) throws {
        guard current else { throw URLError(.userAuthenticationRequired) }
        guard let http = response as? HTTPURLResponse, http.url == request.url,
              !(300..<400).contains(http.statusCode) else { throw URLError(.badServerResponse) }
        if http.statusCode == 401 {
            Shared.defaults.set(true, forKey: "rejected." + scope)
            throw URLError(.userAuthenticationRequired)
        }
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let result = try await Self.session.data(for: authorized(request))
        try check(result.1, for: request)
        return result
    }

    func bytes(for request: URLRequest) async throws -> (URLSession.AsyncBytes, URLResponse) {
        let result = try await Self.session.bytes(for: authorized(request))
        try check(result.1, for: request)
        return result
    }

    struct ConnectionError: LocalizedError {
        var reason: String
        var errorDescription: String? { reason }
    }

    // Validate the key against this origin alone, without existing login cookies.
    private final class DirectConnection: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest) async -> URLRequest? { nil }
    }

    static func connect(_ address: String, _ key: String) async throws {
        guard let url = URL(string: address), url.scheme == "https", url.host?.isEmpty == false,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              ["", "/"].contains(url.path) else {
            throw ConnectionError(reason: "Enter the HTTPS address without a page path or sign-in link.")
        }
        guard key.utf8.count == 64, key.allSatisfy(\.isHexDigit) else {
            throw ConnectionError(reason: "Check that you copied all 64 characters of the access key.")
        }
        var request = URLRequest(url: url.appending(path: "api/snapshot").appending(queryItems: [.init(name: "view", value: "phone")]))
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 30
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.url == request.url else {
            throw ConnectionError(reason: "Use the direct HTTPS address of your dashboard.")
        }
        if http.statusCode == 401 {
            throw ConnectionError(reason: "Logios didn’t accept this key. Copy it again from the server.")
        }
        guard http.statusCode == 200, (try? JSONDecoder().decode(Snapshot.self, from: data)) != nil else {
            throw ConnectionError(reason: "This address didn’t return a Logios dashboard. Check the address and server version.")
        }
        try save(url, key)
    }

    static func scan(_ payload: String) async throws {
        guard let invite = PhoneInvitation(payload) else {
            throw ConnectionError(reason: "Scan the code shown by Pair iPhone in Logios.")
        }
        var request = URLRequest(url: invite.server.appending(path: "api/phone/claim"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["code": invite.code])
        request.timeoutInterval = 12
        let (data, response) = try await session.data(for: request)
        struct Claim: Decodable { let token: String }
        guard let http = response as? HTTPURLResponse, http.url == request.url,
              http.statusCode == 200, let claim = try? JSONDecoder().decode(Claim.self, from: data),
              claim.token.wholeMatch(of: /[a-f0-9]{64}/) != nil else {
            throw ConnectionError(reason: "This code didn’t work. Choose New Code on your Mac and scan again.")
        }
        try save(invite.server, claim.token)
    }

    private static func save(_ url: URL, _ key: String) throws {
        let match = query(url)
        let attrs: [String: Any] = [kSecValueData as String: Data(key.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let result = SecItemUpdate(match as CFDictionary, attrs as CFDictionary)
        if result == errSecItemNotFound {
            guard SecItemAdd(match.merging(attrs) { _, new in new } as CFDictionary, nil) == errSecSuccess
            else { throw URLError(.cannotWriteToFile) }
        } else if result != errSecSuccess { throw URLError(.cannotWriteToFile) }
        Shared.defaults.removeObject(forKey: "rejected." + ConnectionPolicy.scope(server: url, token: key))
        Shared.defaults.set(url.absoluteString, forKey: "server")
    }
}
