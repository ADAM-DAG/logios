import Foundation

// WebKit can select only a supported profile, never a command, binary or path.
struct StackInstall: Equatable, Sendable {
  let host: String
  let starter: Bool
  let profiles: [String]
  let split: Bool
  var local: Bool { host.isEmpty }
  var label: String { local ? "Docker on this Mac" : host }
  var port: Int { split ? 19887 : 8787 }
  static let names = [
    "hermes": "Hermes", "ai": "Hermes and Ollama", "voice": "Dictation", "automation": "n8n",
    "gitea": "Gitea", "kuma": "Uptime Kuma", "vikunja": "Vikunja",
    "homeassistant": "Home Assistant", "restic": "Restic",
  ]
  var tools: String { profiles.compactMap { Self.names[$0] }.joined(separator: ", ") }

  init(request: [String: String], value: String) throws {
    let services = (request["profiles"] ?? "ai").components(separatedBy: ",")
    guard let target = request["target"], ["ssh", "mac"].contains(target),
      (target == "mac" ? value.isEmpty : Self.validHost(value)),
      services.allSatisfy({ Self.names[$0] != nil }), Set(services).count == services.count,
      let choice = request["starter"], ["yes", "no"].contains(choice),
      choice == "no" || services.contains("ai"),
      !services.contains("hermes") || !services.contains("ai"),
      request["split"] != "yes" || target == "ssh"
    else { throw AppFailure.generationFailed }
    host = value
    starter = choice == "yes"
    profiles = services
    split = request["split"] == "yes"
  }

  static func validHost(_ value: String) -> Bool {
    value.count <= 255 &&
      value.wholeMatch(of: #/(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*/#) != nil
  }

  static let providers = [
    "all", "openai-codex", "nous", "anthropic", "xai-oauth", "minimax-oauth",
    "openrouter", "openai-api", "gemini", "deepseek", "custom", "lmstudio",
    "bedrock", "vertex", "azure-foundry",
  ]

  static func python() throws -> String {
    guard let python = ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
      .first(where: FileManager.default.isExecutableFile(atPath:))
    else { throw AppFailure.generationFailed }
    return python
  }

  // Terminal owns the TTY. Provider input, device codes and stdout never pass
  // through the dashboard, the setup bridge or the installer's JSON reports.
  static func hermesCommand(host: String, provider: String, archive: URL) throws -> String {
    guard validHost(host), providers.contains(provider) else { throw AppFailure.generationFailed }
    let entry = """
      import sys
      sys.path.insert(0,sys.argv[1])
      from installer.hermes import main
      sys.exit(main(sys.argv[2:]))
      """
    let args = [try python(), "-I", "-B", "-c", entry, archive.path, "--ssh", host, "--provider", provider]
    let command = args.map { "'" + $0.replacingOccurrences(of: "'", with: "'\\''") + "'" }.joined(separator: " ")
    return """
      #!/bin/sh
      export PATH=/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin
      echo 'Hermes on \(host) · \(provider)'
      exec \(command)
      """
  }

  func process(action: String, archive: URL, home: URL) throws -> Process {
    var args: [String]
    switch action {
    case "aiPlan", "aiInstall":
      args = [action == "aiPlan" ? "plan" : "apply", "--services", profiles.joined(separator: ","),
              "--port", String(port), "--new-only"]
      if split { args += ["--n8n-port", "19679"] }
      if starter { args.append("--starter-models") }
    case "aiStatus": args = ["status"]
    case "openStack": args = ["open"]
    default: throw AppFailure.generationFailed
    }
    let python = try Self.python()
    let process = Process()
    process.executableURL = URL(fileURLWithPath: python)
    process.arguments = ["-I", "-B", "-c", """
      import os, sys, tempfile, zipfile
      from pathlib import Path
      from types import SimpleNamespace
      if sys.version_info < (3, 9):
          sys.exit(3)
      host, action = sys.argv[2:4]
      with tempfile.TemporaryDirectory() as tmp:
          work = tmp
          if not host and action == 'apply':
              # Local Compose bind mounts need a stable source folder across restarts.
              base = Path.home()/'.local/share/logios/releases'
              base.mkdir(mode=0o700, parents=True, exist_ok=True)
              work = tempfile.mkdtemp(dir=base, prefix='mac-')
          with zipfile.ZipFile(sys.argv[1]) as archive:
              archive.extractall(work)
          sys.path.insert(0, work)
          if action == 'open':
              from installer.remote import dispatch
              dispatch('native', SimpleNamespace(ssh=host or None, instance=None, setup_port=0))
          else:
              from installer.agent import main
              ssh = ['--ssh', host] if host else []
              sys.exit(main(['agent', *sys.argv[3:], *ssh]))
      """, archive.path, host] + args
    #if LOGIOS_TEST
    guard host == "lab" else { throw AppFailure.generationFailed }
    process.environment = ["PATH": home.path, "HOME": home.path, "TMPDIR": home.path]
    #else
    var env = ProcessInfo.processInfo.environment.filter { ["HOME", "USER", "TMPDIR", "SSH_AUTH_SOCK"].contains($0.key) }
    env["PATH"] = "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin"
    process.environment = env
    #endif
    process.standardInput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    return process
  }

  func run(action: String, archive: URL, home: URL) throws -> [String: String] {
    let process = try process(action: action, archive: archive, home: home)
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    if process.terminationStatus == 3 { return ["error": "Install Python 3.9+ on this Mac."] }
    guard let plan = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { throw AppFailure.generationFailed }
    if action == "aiPlan", plan["installed"] as? Bool == true {
      let current = plan["current"] as? [String] ?? []
      return ["state": "existing", "hermes": current.contains("hermes") ? "yes" : "no"]
    }
    guard process.terminationStatus == 0, plan["ok"] as? Bool == true,
      let services = plan["services"] as? [String], Set(services) == Set(profiles),
      (plan["ports"] as? [String: Any])?["dashboard"] as? Int == port
    else {
      if action != "aiPlan" {
        return ["error": "Couldn’t verify all services. Check status before trying again."]
      }
      if let docker = plan["docker"] as? String, docker.isEmpty {
        return ["error": local ? "Open Docker Desktop on this Mac and try again." :
          "Start Docker and install Compose on Linux. Check that your SSH user can run docker info."]
      }
      return ["error": "Check access to Docker and the ports. See the manual plan for details."]
    }
    if action == "aiPlan" {
      guard plan["action"] as? String == "install", plan["installed"] as? Bool == false,
        plan["starter_models"] as? Bool == starter, plan["state"] as? String == "planned",
        let platform = plan["platform"] as? String, platform.hasPrefix(local ? "macOS" : "Linux"),
        let docker = plan["docker"] as? String, let major = Int(docker.prefix(while: { $0.isNumber })), major >= 28
      else { return ["error": "Check the target. A new install needs Docker 28+ and Compose."] }
      return ["state": "ready"]
    }
    guard plan["state"] as? String == "running",
      let checks = plan["checks"] as? [String: String], checks["Dashboard"] == "up",
      !profiles.contains("hermes") || checks["Hermes"] == "up",
      !profiles.contains("ai") || (checks["Ollama"] == "up" && checks["Hermes"] == "up")
    else { return ["error": "Waiting for all services. Check status again."] }
    return ["state": "running"]
  }
}
