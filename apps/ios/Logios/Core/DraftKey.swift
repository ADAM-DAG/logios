import CryptoKit
import Foundation
import Security

/// The phone's key for drafts. Editing, sending and deleting a draft are
/// signed with it, and Logios acts only on signatures from a key it was told
/// to trust by hand, so Hermes (or anything else on the server) can write
/// drafts but never send one.
///
/// The key lives in the Secure Enclave and can't leave this phone; the
/// Keychain keeps only the enclave's wrapped handle to it. The simulator has no
/// enclave and gets a plain key instead, which Logios won't trust unless told to.
enum DraftKey {
    private static let service = "logios.draft-key"
    private static let account = "v1"

    private enum Key {
        case enclave(SecureEnclave.P256.Signing.PrivateKey)
        case plain(P256.Signing.PrivateKey)

        var publicKey: P256.Signing.PublicKey {
            switch self {
            case .enclave(let k): k.publicKey
            case .plain(let k): k.publicKey
            }
        }

        func signature(for data: Data) throws -> P256.Signing.ECDSASignature {
            switch self {
            case .enclave(let k): try k.signature(for: data)
            case .plain(let k): try k.signature(for: data)
            }
        }
    }

    nonisolated(unsafe) private static var cached: Key?
    private static let lock = NSLock()

    private static func key() throws -> Key {
        lock.lock()
        defer { lock.unlock() }
        if let cached { return cached }
        let key = try load() ?? create()
        cached = key
        return key
    }

    /// The public key as DER (SubjectPublicKeyInfo), base64: what Logios is told to trust.
    static var publicKey: String? { try? key().publicKey.derRepresentation.base64EncodedString() }

    /// The id Logios knows the key by: the first 16 hex of its DER's SHA-256.
    static var id: String? {
        guard let der = try? key().publicKey.derRepresentation else { return nil }
        return SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined().prefix(16).description
    }

    struct Signed: Encodable, Sendable {
        var action: String
        var body: String?
        var base: String
        var device: String
        var signedAt: Int64
        var signature: String
    }

    /// Signs one action on one draft, over exactly what he saw (`base`) and the text going out (`body`).
    /// Must match `ProcessDraftActions` in the Logios module.
    static func sign(_ action: String, draft: String, base: String, body: String?) throws -> Signed {
        let k = try key()
        guard let device = id else { throw API.Failure(message: "no key") }
        let at = Int64(Date().timeIntervalSince1970 * 1000)
        let bodyHash = body.map { SHA256.hash(data: Data($0.utf8)).map { String(format: "%02x", $0) }.joined() } ?? "-"
        let message = ["logios-draft-v1", action, draft, base, bodyHash, String(at)].joined(separator: "\n")
        let sig = try k.signature(for: Data(message.utf8))
        return Signed(action: action, body: body, base: base, device: device, signedAt: at, signature: sig.derRepresentation.base64EncodedString())
    }

    // MARK: Keychain

    private static func load() throws -> Key? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
        ]
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = out as? Data, let kind = data.first else {
            throw API.Failure(message: "Unlock this iPhone to use the draft key.")
        }
        let rest = data.dropFirst()
        switch kind {
        case 1: return .enclave(try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: rest))
        case 2: return .plain(try P256.Signing.PrivateKey(rawRepresentation: rest))
        default: throw API.Failure(message: "Unrecognized draft key")
        }
    }

    private static func create() throws -> Key {
        let key: Key
        var data: Data
        if SecureEnclave.isAvailable {
            let k = try SecureEnclave.P256.Signing.PrivateKey()
            key = .enclave(k)
            data = Data([1]) + k.dataRepresentation
        } else {
            let k = P256.Signing.PrivateKey()
            key = .plain(k)
            data = Data([2]) + k.rawRepresentation
        }
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data,
        ]
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw API.Failure(message: "keychain \(status)") }
        return key
    }
}
