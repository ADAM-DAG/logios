import Foundation

// Rust also returns user-defined card fields, opaque cursors and revision tokens.
// Keep those values in their original wire type when applying a patch.
enum Payload: Sendable, Codable, Equatable, ExpressibleByDictionaryLiteral,
  ExpressibleByStringLiteral
{
  case null
  case string(String)
  case bool(Bool)
  case number(Double)
  case array([Payload])
  case object([String: Payload])

  init(stringLiteral value: String) { self = .string(value) }
  init(dictionaryLiteral elements: (String, Payload)...) {
    self = .object(Dictionary(uniqueKeysWithValues: elements))
  }
  init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if c.decodeNil() {
      self = .null
    } else if let s = try? c.decode(String.self) {
      self = .string(s)
    } else if let b = try? c.decode(Bool.self) {
      self = .bool(b)
    } else if let n = try? c.decode(Double.self) {
      self = .number(n)
    } else if let a = try? c.decode([Payload].self) {
      self = .array(a)
    } else {
      self = .object(try c.decode([String: Payload].self))
    }
  }
  func encode(to encoder: Encoder) throws {
    var c = encoder.singleValueContainer()
    switch self {
    case .null: try c.encodeNil()
    case .string(let s): try c.encode(s)
    case .number(let n): try c.encode(n)
    case .bool(let b): try c.encode(b)
    case .object(let o): try c.encode(o)
    case .array(let a): try c.encode(a)
    }
  }
  var fields: [String: Payload] {
    if case .object(let o) = self { return o }
    return [:]
  }
  var list: [Payload] {
    if case .array(let a) = self { return a }
    return []
  }
  var text: String {
    if case .string(let s) = self { return s }
    return ""
  }
  var flag: Bool { self == .bool(true) }
  var value: Double {
    if case .number(let n) = self { return n }
    return 0
  }
  var int: Int { Int(exactly: value) ?? 0 }
  var id: String { self["id"].text }
  var date: Date { Date(timeIntervalSince1970: value / 1000) }
  var json: String { String(decoding: (try? JSONEncoder().encode(self)) ?? Data(), as: UTF8.self) }
  subscript(_ field: String) -> Payload {
    get { fields[field] ?? .null }
    set {
      var copy = fields
      copy[field] = newValue
      self = .object(copy)
    }
  }
  func picking(_ keys: [String]) -> Payload { .object(fields.filter { keys.contains($0.key) }) }
  func with(_ updates: [String: Payload]) -> Payload {
    .object(fields.merging(updates) { _, v in v })
  }
  static func strings(_ values: [String]) -> Payload { .array(values.map(Self.string)) }
}

extension String {
  var boardTrim: String { trimmingCharacters(in: .whitespacesAndNewlines) }
  func or(_ fallback: String) -> String { isEmpty ? fallback : self }
  // An ID from another computer must never introduce a path component or query.
  var segment: String {
    guard !isEmpty, self != ".", self != "..", !contains("/") else { return "invalid-id" }
    return addingPercentEncoding(
      withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_.")))
      ?? "invalid-id"
  }
}

struct BoardError: LocalizedError {
  let message: String
  let code: Int
  init(_ message: String, _ code: Int = 0) {
    self.message = message
    self.code = code
  }
  var errorDescription: String? { message }
}

private final class BoardDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
  ) async -> URLRequest? { nil }
}

// One lifetime per ticket. Never look up a cookie by hostname (every tunnel
// has the same hostname), inherit system credentials or follow a redirect.
final class DashboardAPI: Sendable {
  private let session: URLSession
  private let base: URL
  private let token: String
  var port: Int? { base.port }
  private init(session: URLSession, base: URL, token: String) {
    self.session = session
    self.base = base
    self.token = token
  }
  func close() { session.invalidateAndCancel() }
  deinit { close() }

  static func login(_ link: URL, key: String) async throws -> DashboardAPI {
    guard let port = link.port, (1024...65535).contains(port),
      link.absoluteString.wholeMatch(of: #/http:\/\/127\.0\.0\.1:[0-9]{1,5}\/#ticket=[a-f0-9]{64}/#)
        != nil,
      let ticket = link.fragment?.dropFirst(7),
      let base = URL(string: "http://127.0.0.1:\(port)/api/")
    else { throw BoardError("Invalid dashboard address.") }
    let config = URLSessionConfiguration.ephemeral
    config.urlCache = nil
    config.httpShouldSetCookies = false
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.connectionProxyDictionary = [:]
    let session = URLSession(configuration: config, delegate: BoardDelegate(), delegateQueue: nil)
    var request = URLRequest(url: base.appendingPathComponent("login"), timeoutInterval: 12)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(["ticket": String(ticket), "macMailKey": key])
    do {
      let (_, response) = try await session.data(for: request)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200,
        let header = http.value(forHTTPHeaderField: "Set-Cookie"),
        let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: base)
          .first(where: { $0.name == "logios" && $0.isHTTPOnly && $0.domain == "127.0.0.1" }),
        !cookie.value.isEmpty
      else { throw BoardError("Couldn’t sign in. Reconnect to get a new session.") }
      return DashboardAPI(session: session, base: base, token: cookie.value)
    } catch {
      session.invalidateAndCancel()
      throw error
    }
  }

  private func request(_ path: String, method: String, data: Data?, type: String, timeout: Double)
    throws -> URLRequest
  {
    try Task.checkCancellation()
    guard let url = URL(string: path, relativeTo: base)?.absoluteURL.standardized,
      url.scheme == "http", url.host == "127.0.0.1", url.port == port, url.user == nil,
      url.password == nil, url.fragment == nil, url.path.hasPrefix("/api/"),
      !url.pathComponents.contains("..")
    else { throw BoardError("Invalid dashboard request.") }
    var r = URLRequest(url: url, timeoutInterval: timeout)
    r.httpMethod = method
    r.setValue(type, forHTTPHeaderField: "Content-Type")
    r.setValue("logios=" + token, forHTTPHeaderField: "Cookie")
    r.httpBody = data
    return r
  }

  private func check(_ response: URLResponse, _ data: Data = Data()) throws {
    let code = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard code == 200 else {
      if code == 401 { throw BoardError("Session expired. Sign in again.", code) }
      let message = (try? JSONDecoder().decode(Payload.self, from: data))?["error"].text ?? ""
      throw BoardError(
        String(message.prefix(400)).or(
          "Request failed (\(code)). Check the connection and try again."), code)
    }
  }

  func data(
    _ path: String, method: String = "GET", body: Data? = nil,
    contentType: String = "application/json", timeout: Double = 60, attachment: Bool = false
  ) async throws -> Data {
    let req = try request(path, method: method, data: body, type: contentType, timeout: timeout)
    let (data, response) = try await session.data(for: req)
    try check(response, data)
    if attachment {
      guard let http = response as? HTTPURLResponse,
        http.value(forHTTPHeaderField: "Content-Disposition")?.hasPrefix("attachment;") == true,
        path.hasPrefix("mail/files/") || path.hasPrefix("history/files/")
          || path.hasPrefix("mail/content/")
      else { throw BoardError("Attachment unavailable. Refresh the message.") }
    }
    return data
  }

  @discardableResult
  func call(_ path: String, _ method: String = "GET", _ body: Payload? = nil) async throws
    -> Payload
  {
    let bytes = try await data(
      path, method: method, body: body.map { try JSONEncoder().encode($0) },
      timeout: path == "models/download" ? 3610 : method == "POST" ? 300 : 60)
    return try JSONDecoder().decode(Payload.self, from: bytes)
  }

  func follow(
    _ path: String, _ body: Payload, run: String, resume: Bool = false,
    update: @MainActor @Sendable (Payload) -> Void
  ) async throws {
    var started = resume
    for attempt in 0...6 {
      try Task.checkCancellation()
      do {
        let r = try request(
          started ? "chat/runs/" + run.segment : path, method: started ? "GET" : "POST",
          data: started ? nil : try JSONEncoder().encode(body), type: "application/json",
          timeout: 100)
        let (bytes, response) = try await session.bytes(for: r)
        try check(response)
        started = true
        for try await line in bytes.lines where line.hasPrefix("data:") {
          try Task.checkCancellation()
          let event = try JSONDecoder().decode(Payload.self, from: Data(line.dropFirst(5).utf8))
          if event["type"] == "beat" { continue }
          await update(event)
          if event["type"] == "done" || event["done"].flag { return }
          if event["type"] == "error" {
            throw BoardError(event["message"].text.or("The model stopped responding."))
          }
        }
      } catch let error as BoardError where !(500...599).contains(error.code) {
        throw error
      } catch { try Task.checkCancellation() }
      try await Task.sleep(for: .seconds(min(1 << attempt, 8)))
    }
    throw BoardError("The reply was interrupted. Check the connection.")
  }
}
