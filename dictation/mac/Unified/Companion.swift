import BouncerCore
import Foundation

// The app and its private helpers share the dashboard profile. Text travels
// through pipes only, never process arguments, log output or shell commands.
struct Companion: Sendable {
  let executable: URL
  let home: URL

  static var bundled: Self {
    Self(
      executable: Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/logios"),
      home: FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".local/share/logios-rust"))
  }

  func process(_ command: String, input: Pipe, output: Pipe) -> Process {
    let child = Process()
    child.executableURL = executable
    child.arguments = [command]
    child.environment = ["LOGIOS_HOME": home.path, "PATH": "/usr/bin:/bin"]
    // Local agent access for user-approved SSH aliases. ForwardAgent stays disabled.
    if command == "server-setup", let socket = ProcessInfo.processInfo.environment["SSH_AUTH_SOCK"] {
      child.environment?["SSH_AUTH_SOCK"] = socket
    }
    if command == "companion", let reports = ProcessInfo.processInfo.environment["LOGIOS_T3_DIR"] {
      child.environment?["LOGIOS_T3_DIR"] = reports
    }
    child.standardInput = input
    child.standardOutput = output
    child.standardError = FileHandle.nullDevice
    return child
  }

  func run(_ command: String, input data: Data = Data()) async throws -> Data {
    let input = Pipe()
    let output = Pipe()
    let child = process(command, input: input, output: output)
    try Task.checkCancellation()
    try child.run()
    defer { if child.isRunning { child.terminate() } }
    return try await withTaskCancellationHandler {
      try Task.checkCancellation()
      try input.fileHandleForWriting.write(contentsOf: data)
      try input.fileHandleForWriting.close()
      let result = try output.fileHandleForReading.readToEnd() ?? Data()
      child.waitUntilExit()
      try Task.checkCancellation()
      guard child.terminationStatus == 0 else { throw AppFailure.generationFailed }
      return result
    } onCancel: {
      if child.isRunning { child.terminate() }
    }
  }

  func models() async throws -> [WritingModel] {
    try JSONDecoder().decode([WritingModel].self, from: await run("writing-models"))
  }

  static func dashboardLink(_ pipe: Pipe) throws -> URL {
    let data = pipe.fileHandleForReading.availableData
    let line = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .newlines)
    guard line.wholeMatch(of: #/http:\/\/127\.0\.0\.1:[0-9]{1,5}\/#ticket=[a-f0-9]{64}/#) != nil,
      let link = URL(string: line), link.port != nil
    else { throw AppFailure.generationFailed }
    return link
  }
}

struct WritingModel: Decodable, Equatable, Sendable {
  let id: String
  let label: String
  let url: String
}

struct ServerProofreader: ProofreadingService {
  let companion: Companion
  let model: WritingModel
  func prewarm() async {}
  func correct(_ text: String, limit: Int, command: Command) async throws -> ValidatedCorrection {
    try SelectionPolicy(maximumCharacters: limit).validate(text)
    let input = try JSONEncoder().encode([
      "command": command.rawValue, "text": text, "id": model.id, "url": model.url,
    ])
    struct Response: Decodable { let text: String }
    let corrected = try JSONDecoder().decode(
      Response.self, from: await companion.run("proofread", input: input))
    return try OutputValidator.validate(
      original: text, corrected: corrected.text, command: command)
  }
}

extension Companion {
  func speechProvider() async throws -> String {
    struct Provider: Decodable { let url: String }
    return try JSONDecoder().decode(Provider.self, from: await run("speech-provider")).url
  }

  func transcribe(_ audio: Data, provider: String, language: String, clean: Bool, accurate: Bool)
    async throws -> ResultText
  {
    let (type, body) = Connection.multipart(
      audio, language: language, clean: clean, accurate: accurate)
    var input = Data((provider + "\n" + type + "\n").utf8)
    input.append(body)
    struct Response: Decodable { let text: String }
    do {
      let result = try JSONDecoder().decode(Response.self, from: await run("dictate", input: input))
      return try Transcriber.result(result.text, local: false)
    } catch {
      try Task.checkCancellation()
      throw DictationError.unreachable
    }
  }
}
