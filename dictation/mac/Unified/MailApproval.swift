import AppKit
import CryptoKit
import WebKit

private final class NoMailRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
  ) async -> URLRequest? { nil }
}

// The browser gets a normal HttpOnly session. Only this process holds the
// per-view signing key. Never expose the local setup bridge to the server.
@MainActor
final class MailApproval {
  private var login: (port: Int, cookie: String)?
  private let key = P256.Signing.PrivateKey()

  func open(_ view: WKWebView, link: URL) async {
    if let request = await prepare(view, link: link) { view.load(request) }
  }

  // Let the caller keep the current dashboard usable during ticket exchange.
  func prepare(_ view: WKWebView, link: URL) async -> URLRequest? {
    login = nil
    guard let port = link.port, Dashboard.isDashboard(link, port: port),
      let fragment = link.fragment, fragment.hasPrefix("ticket="),
      let ticket = fragment.dropFirst(7).split(separator: "&").first,
      ticket.count == 64,
      let endpoint = URL(string: "http://127.0.0.1:\(port)/api/login")
    else { return nil }
    var request = URLRequest(url: endpoint, timeoutInterval: 12)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONEncoder().encode([
      "ticket": String(ticket), "macMailKey": key.publicKey.derRepresentation.base64EncodedString(),
    ])
    let session = URLSession(configuration: .ephemeral, delegate: NoMailRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    do {
      let (_, response) = try await session.data(for: request)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200,
        let header = http.value(forHTTPHeaderField: "Set-Cookie"),
        let cookie = HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie":header], for: endpoint)
          .first(where: { $0.name == "logios" && $0.isHTTPOnly && $0.domain == "127.0.0.1" })
      else { throw AppFailure.generationFailed }
      login = (port, cookie.value)
      await view.configuration.websiteDataStore.httpCookieStore.setCookie(cookie)
      var parts = URLComponents(url: link, resolvingAgainstBaseURL: false)
      parts?.fragment = fragment.hasSuffix("&models") ? "services/models" :
        fragment.hasSuffix("&speech") ? "services/speech" : nil
      guard let target = parts?.url else { return nil }
      return URLRequest(url: target)
    } catch {
      // Never pass a Mac approval ticket to page scripts on a failed exchange.
      return URLRequest(url: endpoint.deletingLastPathComponent().deletingLastPathComponent())
    }
  }

  // No script message handler on the remote WebView. Both endpoints and
  // the complete payload schema are fixed here, with separate session cookies.
  private struct Vitals: Codable {
    let memUsed, memTotal, diskUsed, diskTotal, uptimeSec, cores: UInt64
    let cpuFraction: Double
    let load: [Double]
  }

  private func transfer(_ path: String, method: String, body: Data? = nil,
    contentType: String = "application/json", timeout: TimeInterval = 5
  ) async throws -> Data {
    guard let login, let url = URL(string: "http://127.0.0.1:\(login.port)/api/\(path)")
    else { throw AppFailure.generationFailed }
    var request = URLRequest(url: url, timeoutInterval: timeout)
    request.httpMethod = method
    request.setValue(contentType, forHTTPHeaderField: "Content-Type")
    request.setValue("logios=" + login.cookie, forHTTPHeaderField: "Cookie")
    request.httpBody = body
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.urlCache = nil
    let session = URLSession(configuration: config, delegate: NoMailRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    let (data, response) = try await session.data(for: request)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw AppFailure.generationFailed }
    return data
  }

  struct Speech: Decodable {
    let id: String
    let status: String
    let managed: Bool?
    var supportsShortcut = false
    enum CodingKeys: String, CodingKey { case id, status, managed }
    var running: Bool { status == "up" }
    var whisper: Bool { managed == true }
  }

  func speech() async throws -> Speech {
    if let data = try? await transfer("services/speech", method: "GET", timeout: 8) {
      var service = try JSONDecoder().decode(Speech.self, from: data)
      service.supportsShortcut = service.whisper
      return service
    }
    try Task.checkCancellation()
    // Beta 42 and earlier expose status and preview only.
    struct Services: Decodable { let services: [Speech] }
    let data = try await transfer("services?fresh=1", method: "GET", timeout: 18)
    guard let service = try JSONDecoder().decode(Services.self, from: data).services.first(where: { $0.id == "speech" })
    else { throw DictationError.unreachable }
    return service
  }

  func transcribe(_ audio: Data, language: String, whisperOnly: Bool) async throws -> ResultText {
    let (type, body) = Connection.multipart(audio, language: language, clean: false, accurate: false)
    let path = whisperOnly ? "transcribe/whisper" : "transcribe"
    let data = try await transfer(path, method: "POST", body: body, contentType: type, timeout: 90)
    struct Transcript: Decodable { let text: String }
    return try Transcriber.result(JSONDecoder().decode(Transcript.self, from: data).text, local: false)
  }

  func report(from local: MailApproval) async throws {
    let data = try await local.transfer("host-stats", method: "GET")
    let stats = try JSONDecoder().decode(Vitals.self, from: data)
    try Task.checkCancellation()
    _ = try await transfer("mac-stats", method: "POST", body: JSONEncoder().encode(stats))
  }

  func revokeStats() async {
    _ = try? await transfer("mac-stats", method: "DELETE")
  }

  struct FileReview: Codable {
    let name, hash: String
    let size: UInt64
  }

  struct Review: Codable {
    let action, id, account, mailbox, to, subject: String
    let base, text, kind, cc, bcc, formatting: String?
    let files: [FileReview]?
    let uid, validity: UInt64?
    let gmailId: String?
    var at: Int64?
  }

  func confirm(_ input: String, machine: String) -> String? {
    guard input.utf8.count < 360000,
      var review = try? JSONDecoder().decode(Review.self, from: Data(input.utf8)),
      ["send","discard","trash"].contains(review.action),
      [review.mailbox, review.to, review.cc ?? "", review.bcc ?? ""].allSatisfy({
        !$0.contains(where: { $0.isNewline }) && $0.utf8.count <= 16384
      })
    else { return nil }
    let trash = review.action == "trash"
    let send = review.action == "send"
    let verb = trash ? "Move to Trash" : send ? "Send email" : "Discard draft"
    let alert = NSAlert()
    alert.messageText = verb + "?"
    let files = review.files ?? []
    var headers = [(trash ? "From" : "To") + "  " + review.to]
    if let cc = review.cc, !cc.isEmpty { headers.append("Cc  " + cc) }
    if let bcc = review.bcc, !bcc.isEmpty { headers.append("Bcc  " + bcc) }
    let count = headers.reduce(0) { $0 + $1.split(separator: "@").count - 1 }
    alert.informativeText = "\(machine)  ·  \(review.mailbox)"
    if !trash {
      alert.informativeText += "\n\(count) recipient\(count == 1 ? "" : "s")  ·  \(files.count) attachment\(files.count == 1 ? "" : "s")"
    }
    for file in files {
      headers.append("📎  \(file.name)  ·  \(file.size) bytes")
    }
    let scroll = NSScrollView(frame: NSRect(x:0,y:0,width:420,height:280))
    let text = NSTextView(frame: scroll.bounds)
    text.isEditable = false
    text.isRichText = false
    text.font = .systemFont(ofSize: 13)
    text.textContainerInset = NSSize(width:8,height:8)
    text.isVerticallyResizable = true
    text.textContainer?.widthTracksTextView = true
    text.string = headers.joined(separator: "\n") + "\n\n" + review.subject + "\n\n" + (trash ? "This moves the message to the provider’s Trash." : review.text ?? "")
    scroll.hasVerticalScroller = true
    scroll.documentView = text
    alert.accessoryView = scroll
    alert.addButton(withTitle:"Cancel")
    alert.addButton(withTitle:verb)
    #if LOGIOS_TEST
    // The test runner must never take focus with a modal over another app.
    guard MacTest.approveReview else { return nil }
    #else
    guard alert.runModal() == .alertSecondButtonReturn else { return nil }
    #endif
    review.at = Int64(Date().timeIntervalSince1970 * 1000)
    guard let bytes = try? JSONEncoder().encode(review),
      let signature = try? key.signature(for:bytes).derRepresentation,
      let response = try? JSONEncoder().encode(["payload":String(decoding: bytes, as: UTF8.self),
        "signature":signature.base64EncodedString()]) else { return nil }
    return String(decoding: response, as: UTF8.self)
  }
}
