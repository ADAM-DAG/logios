import Foundation

// Only this client talks to the privately issued HTTPS endpoint. It uses the
// existing server certificate pin without adding trust exceptions to WebKit,
// the app, or the user's keychain. Audio and results stay in anonymous pipes.
struct PairedSpeech {
  enum Operation: String { case health, preview, final }
  struct Reply: Codable {
    var text: String?
    var error: String?
  }

  #if SPEECH_CLIENT
  static func serve() async throws -> String {
    let args = CommandLine.arguments
    guard args.count == 5, let operation = Operation(rawValue: args[1]) else {
      throw DictationError.failed
    }
    if operation == .health {
      let connection = try Connection.load()
      guard let url = URL(string: "/health", relativeTo: connection.endpoint)?.absoluteURL else {
        throw DictationError.setup
      }
      let session = await SpeechSessions.shared.session(for: connection, preview: true)
      let (data, response) = try await session.data(from: url)
      guard (response as? HTTPURLResponse)?.statusCode == 200,
        try JSONDecoder().decode([String: String].self, from: data)["status"] == "ok"
      else { throw DictationError.unreachable }
      return "ok"
    }
    guard let audio = try FileHandle.standardInput.readToEnd(), !audio.isEmpty else {
      throw DictationError.empty
    }
    let result = try await Transcriber.remote(
      audio, language: args[2], clean: args[3] == "clean", accurate: args[4] == "2b",
      preview: operation == .preview,
      expectedPair: ProcessInfo.processInfo.environment["LOGIOS_SPEECH_PAIR"])
    return result.text
  }
  #else
  private static var executable: URL {
    Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/logios-speech")
  }

  static func run(
    _ operation: Operation, audio: Data = Data(), language: String = "",
    clean: Bool = false, accurate: Bool = false, expectedPair: String? = nil
  ) async throws -> String {
    let input = Pipe()
    let output = Pipe()
    let child = Process()
    child.executableURL = executable
    child.arguments = [
      operation.rawValue, language, clean ? "clean" : "verbatim", accurate ? "2b" : "nano",
    ]
    child.environment = ["CFFIXED_USER_HOME": FileManager.default.homeDirectoryForCurrentUser.path]
    if let expectedPair { child.environment?["LOGIOS_SPEECH_PAIR"] = expectedPair }
    child.standardInput = input
    child.standardOutput = output
    child.standardError = FileHandle.nullDevice
    let writer = input.fileHandleForWriting
    _ = fcntl(writer.fileDescriptor, F_SETNOSIGPIPE, 1)
    try Task.checkCancellation()
    try child.run()
    defer { if child.isRunning { child.terminate() } }
    return try await withTaskCancellationHandler {
      try Task.checkCancellation()
      try writer.write(contentsOf: audio)
      try writer.close()
      let bytes = try output.fileHandleForReading.readToEnd() ?? Data()
      child.waitUntilExit()
      try Task.checkCancellation()
      guard child.terminationStatus == 0 else { throw DictationError.unreachable }
      let reply = try JSONDecoder().decode(Reply.self, from: bytes)
      if let message = reply.error { throw DictationError(rawValue: message) ?? .failed }
      guard let text = reply.text else { throw DictationError.failed }
      return text
    } onCancel: {
      if child.isRunning { child.terminate() }
    }
  }
  #endif
}

#if SPEECH_CLIENT
@main struct SpeechClient {
  static func main() async throws {
    let reply: PairedSpeech.Reply
    do {
      reply = .init(text: try await PairedSpeech.serve())
    } catch {
      reply = .init(error: (error as? DictationError ?? .unreachable).rawValue)
    }
    try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(reply))
  }
}
#endif
