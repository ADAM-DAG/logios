import Foundation
import Security

enum Pairing {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrAccessGroup as String: Shared.group,
         kSecAttrService as String: "Logios",
         kSecAttrAccount as String: Shared.server.absoluteString]
    }

    static var token: String? {
        var request = query
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func authorize(_ request: inout URLRequest) {
        guard let url = request.url, url.scheme == "https",
              url.host == Shared.server.host, url.port == Shared.server.port,
              let token else { return }
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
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
        var request = URLRequest(url: url.appending(path: "api/snapshot"))
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        request.timeoutInterval = 30
        let session = URLSession(configuration: .ephemeral, delegate: DirectConnection(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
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
        let session = URLSession(configuration: .ephemeral, delegate: DirectConnection(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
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
        var match = query
        match[kSecAttrAccount as String] = url.absoluteString
        let attrs: [String: Any] = [kSecValueData as String: Data(key.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let result = SecItemUpdate(match as CFDictionary, attrs as CFDictionary)
        if result == errSecItemNotFound {
            guard SecItemAdd(match.merging(attrs) { _, new in new } as CFDictionary, nil) == errSecSuccess
            else { throw URLError(.cannotWriteToFile) }
        } else if result != errSecSuccess { throw URLError(.cannotWriteToFile) }
        Shared.defaults.set(url.absoluteString, forKey: "server")
    }
}
