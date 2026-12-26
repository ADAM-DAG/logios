import Foundation

// Only these three operations can reach the bundled installer from WebKit.
// No terminal command, options, paths, Python code or ports come from the page.
struct AIInstall: Equatable, Sendable {
  let host: String
  let starter: Bool

  func run(action: String, archive: URL, home: URL) throws -> [String: String] {
    var args: [String]
    switch action {
    case "aiPlan", "aiInstall":
      args = [action == "aiPlan" ? "plan" : "apply", "--ssh", host,
              "--services", "ai", "--port", "8787", "--new-only"]
      if starter { args.append("--starter-models") }
    case "aiStatus": args = ["status", "--ssh", host]
    default: throw AppFailure.generationFailed
    }
    let python = ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
      .first(where: FileManager.default.isExecutableFile(atPath:))
    let prerequisite = ["error": "Use Python 3.9+ on your Mac or follow the Terminal steps below."]
    guard let python else { return prerequisite }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: python)
    process.arguments = ["-I", "-B", "-c", """
      import os, sys, tempfile, zipfile
      if sys.version_info < (3, 9):
          sys.exit(3)
      with tempfile.TemporaryDirectory() as work:
          with zipfile.ZipFile(sys.argv[1]) as archive:
              archive.extractall(work)
          sys.path.insert(0, work)
          from installer.agent import main
          sys.exit(main(['agent', *sys.argv[2:]]))
      """, archive.path] + args
    #if LOGIOS_TEST
    guard host == "lab" else { throw AppFailure.generationFailed }
    // Only the isolated fixture executable can resolve as ssh.
    process.environment = ["PATH": home.path, "HOME": home.path, "TMPDIR": home.path]
    #else
    var env = ProcessInfo.processInfo.environment.filter { ["HOME", "USER", "TMPDIR", "SSH_AUTH_SOCK"].contains($0.key) }
    env["PATH"] = "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin"
    process.environment = env
    #endif
    let pipe = Pipe()
    process.standardInput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    process.standardOutput = pipe
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    if process.terminationStatus == 3 { return prerequisite }
    guard let plan = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw AppFailure.generationFailed }
    if action == "aiPlan", plan["installed"] as? Bool == true { return ["state": "existing"] }
    guard process.terminationStatus == 0, plan["ok"] as? Bool == true,
      let services = plan["services"] as? [String], services == ["ai"],
      (plan["ports"] as? [String: Any])?["dashboard"] as? Int == 8787
    else {
      if action != "aiPlan" {
        return ["error": "Couldn’t verify both services. Check status and Docker logs before retrying. Keep existing data."]
      }
      if let docker = plan["docker"] as? String, docker.isEmpty {
        return ["error": "Start Docker and install Compose on Linux. Check that your SSH user can run docker info."]
      }
      return ["error": "Check SSH, Docker access and port 8787. Run the Terminal plan below for details."]
    }
    if action == "aiPlan" {
      guard plan["action"] as? String == "install", plan["installed"] as? Bool == false,
        plan["starter_models"] as? Bool == starter, plan["state"] as? String == "planned",
        let platform = plan["platform"] as? String, platform.hasPrefix("Linux"),
        let docker = plan["docker"] as? String, let major = Int(docker.prefix(while: { $0.isNumber })), major >= 28
      else { return ["error": "A new Linux installation needs Docker 28+ and Compose. Check the target and retry."] }
      return ["state": "ready"]
    }
    guard plan["state"] as? String == "running",
      let checks = plan["checks"] as? [String: String],
      ["Dashboard", "Ollama", "Hermes"].allSatisfy({ checks[$0] == "up" })
    else { return ["error": "Waiting for all services. Check status again."] }
    return ["state": "running"]
  }
}
