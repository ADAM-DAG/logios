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

    static func connect(_ address: String, _ key: String) async throws {
        guard let url = URL(string: address), url.scheme == "https", url.host != nil,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              ["", "/"].contains(url.path), key.count == 64 else { throw URLError(.badURL) }
        var request = URLRequest(url: url.appending(path: "api/snapshot"))
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.userAuthenticationRequired) }
        _ = try JSONDecoder().decode(Snapshot.self, from: data)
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
