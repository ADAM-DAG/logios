import Foundation

// Only a device challenge and an indexed list of models cross the SSH bridge.
// A single process owns the session. No login material is persisted on the Mac.
@MainActor
final class HermesLogin {
  static let domains = [
    "openai-codex": ["auth.openai.com"], "nous": ["nousresearch.com"],
    "xai-oauth": ["x.ai", "grok.com"], "minimax-oauth": ["minimax.io", "minimaxi.com"],
  ]
  let id = UUID().uuidString
  let host: String
  let provider: String
  private let process = Process()
  private let input = Pipe()
  private var phase = "waiting"
  private var fields: [String: Any] = [:]
  var response: [String: Any] {
    fields.merging(["phase": phase, "session": id]) { _, new in new }
  }

  init(host: String, provider: String, archive: URL, home: URL) throws {
    guard StackInstall.validHost(host), Self.domains[provider] != nil else {
      throw AppFailure.generationFailed
    }
    self.host = host
    self.provider = provider
    process.executableURL = URL(fileURLWithPath: try StackInstall.python())
    process.arguments = ["-I", "-B", "-c", """
      import sys
      sys.path.insert(0,sys.argv[1])
      from installer.hermes_login import launch
      launch(*sys.argv[2:])
      """, archive.path, host, provider]
    try StackInstall.configure(process, host: host, home: home)
    let output = Pipe()
    process.standardInput = input
    process.standardOutput = output
    try process.run()
    Task { [weak self] in
      do {
        var line = Data()
        for try await byte in output.fileHandleForReading.bytes {
          guard let self, line.count < 32768 else { break }
          if byte != 10 { line.append(byte); continue }
          guard let data = try JSONSerialization.jsonObject(with: line) as? [String: Any],
            self.receive(data) else { break }
          if self.phase == "connected" { return }
          line.removeAll()
        }
      } catch {}
      self?.stop()
    }
  }

  static func validURL(_ value: String, for provider: String) -> Bool {
    if provider == "openai-codex" { return value == "https://auth.openai.com/codex/device" }
    guard value.utf8.count <= 2048, let url = URL(string: value), url.scheme == "https",
      let host = url.host?.lowercased(), url.user == nil, url.password == nil, url.port == nil,
      let allowed = domains[provider] else { return false }
    return allowed.contains { host == $0 || host.hasSuffix("." + $0) }
  }

  private func receive(_ data: [String: Any]) -> Bool {
    guard let next = data["phase"] as? String else { return false }
    switch (phase, next) {
    case ("waiting", "device"):
      guard let url = data["url"] as? String, Self.validURL(url, for: provider),
        let code = data["code"] as? String, code.wholeMatch(of: #/[a-zA-Z0-9_-]{4,64}/#) != nil
      else { return false }
      fields = ["code": code, "url": url]
    case ("authorized", "models"):
      guard let models = data["models"] as? [String], (1...100).contains(models.count),
        models.allSatisfy({ $0.wholeMatch(of: #/[a-zA-Z0-9._:/+-]{1,160}/#) != nil })
      else { return false }
      fields = ["models": models]
    case ("device", "authorized"), ("saving", "connected"): fields = [:]
    default: return false
    }
    phase = next
    return true
  }

  func save(_ choice: String) throws {
    guard phase == "models", let models = fields["models"] as? [String],
      let index = Int(choice), models.indices.contains(index)
    else { throw AppFailure.generationFailed }
    phase = "saving"
    fields = [:]
    do { try input.fileHandleForWriting.write(contentsOf: Data("\(index)\n".utf8)) }
    catch { stop() }
  }

  func stop() {
    try? input.fileHandleForWriting.close()
    if process.isRunning { process.terminate() }
    guard phase != "connected", phase != "failed" else { return }
    let reason: String
    switch phase {
    case "device": reason = "Sign-in expired or was declined. Request a new code."
    case "authorized", "models": reason = "Couldn’t load or save a model. Reconnect to choose one."
    case "saving": reason = "Couldn’t confirm the restart. Check Hermes on \(host) before reconnecting."
    default: reason = "Couldn’t request a code. Check that Hermes is running and \(host) can reach the provider."
    }
    fields = ["error": reason]
    phase = "failed"
  }
}
