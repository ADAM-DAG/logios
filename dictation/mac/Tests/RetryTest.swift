import Foundation

final class LocalStub: URLProtocol, @unchecked Sendable {
  static let count = NSLock()
  nonisolated(unsafe) static var hits = [String: Int]()
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    let url = request.url!
    let key = url.lastPathComponent
    let i = Self.count.withLock {
      Self.hits[key, default: 0] += 1
      return Self.hits[key]!
    }
    let code = key == "recover" ? [429, 503, 200][i - 1] : Int(key)!
    let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: nil)!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}
}
@main struct Check {
  static func main() async throws {
    let pool = SpeechSessions()
    let url = URL(string: "https://example.invalid/speech")!
    let a = Connection(endpoint: url, token: "fixture", certificate: Data([1]))
    let b = Connection(endpoint: url, token: "fixture", certificate: Data([2]))
    let first = await pool.session(for: a, preview: false)
    let reused = await pool.session(for: a, preview: false)
    let draft = await pool.session(for: a, preview: true)
    let rotated = await pool.session(for: b, preview: false)
    precondition(first === reused && first !== draft && first !== rotated)
    precondition(draft.configuration.timeoutIntervalForResource == 5)
    precondition(first.configuration.timeoutIntervalForResource == 35)
    precondition(rotated.configuration.urlCredentialStorage == nil)
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [LocalStub.self]
    let session = URLSession(configuration: config)
    for (key, n, code) in [("recover", 3, 200), ("401", 1, 401), ("503", 3, 503)] {
      let (_, reply) = try await Transcriber.send(
        URLRequest(url: URL(string: "https://example.invalid/" + key)!), session: session)
      precondition(
        (reply as! HTTPURLResponse).statusCode == code
          && LocalStub.count.withLock { LocalStub.hits[key] == n })
    }
    print("Busy retry, limit and auth tests passed.")
  }
}
