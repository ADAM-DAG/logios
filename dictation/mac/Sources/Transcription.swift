import CryptoKit
import Foundation
import Security

enum DictationError: String, Error {
  case setup = "Run Scripts/pair to connect the server"
  case unreachable = "Server unavailable"
  case denied = "Server rejected access. Pair again"
  case empty = "No speech detected"
  case local = "Local Whisper unavailable"
  case failed = "Could not transcribe"
  case tooLong = "Recording exceeds the limit"
}

struct ResultText {
  let text: String
  let local: Bool
}

struct Connection: Equatable {
  let endpoint: URL
  let token: String
  let certificate: Data

  // Bind both live and final audio to the exact pairing at record time.
  // The helper receives only this identifier, never the token, in its environment.
  var identifier: String {
    var digest = SHA256()
    digest.update(data: Data("speech-v1\n\(endpoint.absoluteString)\n\(token)\n".utf8))
    digest.update(data: certificate)
    return Data(digest.finalize()).base64EncodedString()
  }

  static func load() throws -> Connection {
    let home = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent("Library/Application Support/Logios Dictation")
    func read(_ name: String) throws -> String {
      try String(contentsOf: home.appendingPathComponent(name), encoding: .utf8)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    }
    guard let raw = try? read("url"), let endpoint = URL(string: raw),
      endpoint.scheme == "https", endpoint.host?.isEmpty == false, endpoint.user == nil,
      endpoint.path(percentEncoded: true) == "/v1/audio/transcriptions",
      (1...65535).contains(endpoint.port ?? 443),
      endpoint.password == nil, endpoint.query == nil, endpoint.fragment == nil,
      let token = try? read("token"), !token.isEmpty, !token.contains(where: { $0.isWhitespace }),
      let der = try? Data(contentsOf: home.appendingPathComponent("server.der")),
      SecCertificateCreateWithData(nil, der as CFData) != nil
    else { throw DictationError.setup }
    return Connection(endpoint: endpoint, token: token, certificate: der)
  }

  func request(_ audio: Data, language: String, clean: Bool, accurate: Bool = false) -> URLRequest {
    let (type, body) = Self.multipart(audio, language: language, clean: clean, accurate: accurate)
    var request = URLRequest(url: endpoint)
    request.httpMethod = "POST"
    request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    request.setValue(type, forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    return request
  }

  static func multipart(_ audio: Data, language: String, clean: Bool, accurate: Bool)
    -> (String, Data)
  {
    let boundary = UUID().uuidString
    var body = Data()
    let fields = [
      ("model", accurate ? "2b" : "whisper-1"), ("response_format", "json"),
      ("transcript_mode", clean ? "clean" : "verbatim"), ("language", language),
    ]
    for (key, value) in fields where !value.isEmpty {
      body.append(
        Data(
          "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(key)\"\r\n\r\n\(value)\r\n"
            .utf8))
    }
    body.append(
      Data(
        "--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
          .utf8))
    body.append(audio)
    body.append(Data("\r\n--\(boundary)--\r\n".utf8))
    return ("multipart/form-data; boundary=" + boundary, body)
  }
}

// Keep at most one connection per timeout class. Re-pairing rotates both the
// transport and its certificate pin before another request can use it.
actor SpeechSessions {
  static let shared = SpeechSessions()
  private var paired: Connection?
  private var sessions: [Bool: URLSession] = [:]

  func session(for connection: Connection, preview: Bool) -> URLSession {
    if paired != connection {
      sessions.values.forEach { $0.finishTasksAndInvalidate() }
      sessions.removeAll()
      paired = connection
    }
    if let cached = sessions[preview] { return cached }
    let config = URLSessionConfiguration.ephemeral
    config.tlsMinimumSupportedProtocolVersion = .TLSv12
    config.timeoutIntervalForRequest = 10
    config.timeoutIntervalForResource = preview ? 5 : 35
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.httpCookieStorage = nil
    let session = URLSession(
      configuration: config, delegate: PinnedTLS(connection), delegateQueue: nil)
    sessions[preview] = session
    return session
  }
}

// Trust only the specific certificate copied from the server through SSH.
// This never changes the Mac's or another app's trust settings.
final class PinnedTLS: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
  let connection: Connection
  init(_ connection: Connection) { self.connection = connection }
  func urlSession(
    _ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let space = challenge.protectionSpace
    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
      space.host == connection.endpoint.host, space.port == (connection.endpoint.port ?? 443),
      let trust = space.serverTrust,
      let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first,
      SecCertificateCopyData(leaf) as Data == connection.certificate,
      SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
      SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
      SecTrustEvaluateWithError(trust, nil)
    else {
      completionHandler(.cancelAuthenticationChallenge, nil)
      return
    }
    completionHandler(.useCredential, URLCredential(trust: trust))
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

enum Transcriber {
  enum Route: String, CaseIterable {
    case auto = "Server with Mac fallback"
    case server = "Server only"
    case mac = "Mac only"
    #if LOGIOS_UNIFIED
    case dashboard = "Dashboard dictation service"
    case connected = "Connected dashboard"

    var title: String {
      switch self {
      case .dashboard: "Mac dashboard provider"
      case .connected: "Server Whisper"
      case .server: "Cohere on paired server"
      case .auto: "Cohere + Mac fallback"
      case .mac: "Whisper on This Mac"
      }
    }
    #endif

    var usesPair: Bool { self == .server || self == .auto }
  }
  static var whisper: String? {
    ["/opt/homebrew/bin/whisper-cli", "/usr/local/bin/whisper-cli"]
      .first(where: FileManager.default.isExecutableFile(atPath:))
  }
  static var model: URL {
    #if LOGIOS_UNIFIED
    if let url = UserDefaults.standard.url(forKey: "whisperModel"), url.isFileURL {
      return url
    }
    #endif
    return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(
      ".cache/whisper/ggml-small.bin")
  }
  static var offlineReady: Bool {
    whisper != nil && FileManager.default.isReadableFile(atPath: model.path)
  }

  // The GPU gateway can briefly report pressure just after a previous decode.
  // Never resend an ambiguous timeout or an authentication failure.
  static func send(_ request: URLRequest, session: URLSession) async throws -> (Data, URLResponse) {
    for attempt in 0...2 {
      let result = try await session.data(for: request)
      let status = (result.1 as? HTTPURLResponse)?.statusCode
      if attempt == 2 || (status != 429 && status != 503) { return result }
      try await Task.sleep(for: .milliseconds(attempt == 0 ? 240 : 480))
    }
    throw DictationError.unreachable
  }

  // Previews stay in memory and yield immediately on a busy server. Only a
  // final request can retry or fall back to the offline recognizer.
  static func remote(
    _ audio: Data, language: String, clean: Bool, accurate: Bool, preview: Bool = false,
    expectedPair: String? = nil
  ) async throws -> ResultText {
    #if BUNDLED_SPEECH
    let text = try await PairedSpeech.run(
      preview ? .preview : .final, audio: audio, language: language, clean: clean, accurate: accurate,
      expectedPair: expectedPair)
    return try result(text, local: false)
    #else
    let connection = try Connection.load()
    guard expectedPair == nil || expectedPair == connection.identifier else { throw DictationError.setup }
    let session = await SpeechSessions.shared.session(for: connection, preview: preview)
    let request = connection.request(
      audio, language: language, clean: clean, accurate: accurate)
    try Task.checkCancellation()
    let (data, response) =
      try await preview ? session.data(for: request) : send(request, session: session)
    let code = (response as? HTTPURLResponse)?.statusCode
    switch code {
    case 200:
      struct Transcript: Decodable { let text: String }
      let value = try JSONDecoder().decode(Transcript.self, from: data)
      return try result(value.text, local: false)
    case 401, 403: throw DictationError.denied
    case 413: throw DictationError.tooLong
    case 429, 502, 503, 504: throw DictationError.unreachable
    default: throw DictationError.failed
    }
    #endif
  }

  static func transcribe(
    _ file: URL, recording: Data? = nil, language: String, clean: Bool, route: Route,
    accurate: Bool = false, expectedPair: String? = nil, expectedProvider: String? = nil
  ) async throws -> ResultText {
    #if LOGIOS_UNIFIED
    if route == .connected { throw DictationError.unreachable }
    if route == .dashboard {
      guard let url = UserDefaults.standard.string(forKey: "speechProvider"),
        expectedProvider == nil || url == expectedProvider else {
        throw DictationError.setup
      }
      return try await Companion.bundled.transcribe(
        recording ?? Data(contentsOf: file), provider: url,
        language: language, clean: clean, accurate: accurate)
    }
    #endif
    if route.usesPair {
      do {
        return try await remote(
          recording ?? Data(contentsOf: file), language: language, clean: clean, accurate: accurate,
          expectedPair: expectedPair)
      } catch {
        try Task.checkCancellation()
        let problem = error as? DictationError ?? .unreachable
        if route == .server || problem == .empty || !offlineReady { throw problem }
      }
    }
    guard let whisper, offlineReady else { throw DictationError.local }
    // whisper-cli requires a file. Remote requests can use the WAV in memory.
    if let recording {
      try FileManager.default.createDirectory(
        at: file.deletingLastPathComponent(), withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
      try recording.write(to: file, options: .atomic)
    }
    defer { if recording != nil { try? FileManager.default.removeItem(at: file) } }
    let proc = Process()
    let pipe = Pipe()
    proc.executableURL = URL(fileURLWithPath: whisper)
    proc.arguments = [
      "-m", model.path, "-l", language.isEmpty ? "auto" : language,
      "-np", "-nt", "-t", "4", "-f", file.path,
    ]
    proc.standardOutput = pipe
    proc.standardError = FileHandle.nullDevice
    try Task.checkCancellation()
    try proc.run()
    // Register after launch so cancellation during run() also sees a live child.
    let data = await withTaskCancellationHandler {
      let output = pipe.fileHandleForReading.readDataToEndOfFile()
      proc.waitUntilExit()
      return output
    } onCancel: {
      if proc.isRunning { proc.terminate() }
    }
    try Task.checkCancellation()
    guard proc.terminationStatus == 0 else { throw DictationError.local }
    return try result(String(decoding: data, as: UTF8.self), local: true)
  }

  static func result(_ raw: String, local: Bool) throws -> ResultText {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard text.utf8.count <= 64_000 else { throw DictationError.tooLong }
    guard !text.isEmpty, !["[blank_audio]", "[silence]", "(silence)"].contains(text.lowercased())
    else {
      throw DictationError.empty
    }
    return ResultText(text: text, local: local)
  }
}
