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
  var tools: String { profiles.isEmpty ? "Logios dashboard" : profiles.compactMap { Self.names[$0] }.joined(separator: ", ") }

  init(request: [String: String], value: String) throws {
    let choice = request["profiles"] ?? "ai"
    let services = choice == "core" ? [] : choice.components(separatedBy: ",")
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
    "all", "nous", "anthropic", "xai-oauth", "minimax-oauth",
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

  func process(action: String, archive: URL, home: URL, dashboardPort: Int? = nil) throws -> Process {
    var args: [String]
    switch action {
    case "aiPlan", "aiInstall", "aiResume":
      args = [action == "aiPlan" ? "plan" : "apply", "--services", profiles.isEmpty ? "core" : profiles.joined(separator: ","),
              "--port", String(port), action == "aiResume" ? "--resume-only" : "--new-only"]
      if split { args += ["--n8n-port", "19679"] }
      if starter { args.append("--starter-models") }
    case "addDictation":
      guard !local, let dashboardPort, (1024...65535).contains(dashboardPort)
      else { throw AppFailure.generationFailed }
      args = ["add-dictation", "--port", String(dashboardPort)]
    case "aiUpdate": args = ["update-dashboard"]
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
    try Self.configure(process, host: host, home: home)
    return process
  }

  static func configure(_ process: Process, host: String, home: URL) throws {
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
  }

  func run(action: String, archive: URL, home: URL, dashboardPort: Int? = nil) throws -> [String: String] {
    let process = try process(action: action, archive: archive, home: home, dashboardPort: dashboardPort)
    let pipe = Pipe()
    process.standardOutput = pipe
    try process.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    if process.terminationStatus == 3 { return ["error": "Install Python 3.9+ on this Mac."] }
    guard let plan = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return ["error": "No response from the installer. Check the connection to " + label + "."] }
    if action == "addDictation" {
      let state = plan["state"] as? String ?? ""
      if process.terminationStatus == 0, plan["ok"] as? Bool == true, state == "ready" {
        return ["state": state]
      }
      return ["state": ["download", "model", "dashboard", "unavailable"].contains(state) ? state : "error"]
    }
    let checks = plan["checks"] as? [String: String] ?? [:]
    let same = (plan["services"] as? [String]).map { Set($0) == Set(profiles) } == true
      && (plan["ports"] as? [String: Any])?["dashboard"] as? Int == port
    let current = plan["current"] as? [String] ?? []
    let installed = plan["installed"] as? Bool == true
    if action == "aiUpdate" {
      guard process.terminationStatus == 0, plan["state"] as? String == "updated",
        plan["ok"] as? Bool == true, plan["plan_session"] as? Bool == true else {
        return ["error": "Couldn’t update the dashboard. Check Docker and the running installation."]
      }
      return ["state": "existing", "planAccess": "yes"]
    }
    if action == "aiPlan", installed {
      let access = plan["plan_session"] as? Bool == true ? "yes" :
        plan["dashboard_update"] as? Bool == true ? "update" : "unavailable"
      return ["state": "existing", "hermes": current.contains("hermes") ? "yes" : "no", "planAccess": access]
    }
    let state = plan["state"] as? String
    var names = ["Dashboard"]
    for service in profiles {
      if service == "ai" { names += ["Hermes", "Ollama"] }
      else if let name = Self.names[service] { names.append(name) }
    }
    let details = names.map { name -> String in
      let value = checks["Installed " + name] ?? checks[name]
      switch value {
      case "up": return name + " running"
      case "down": return name + " unavailable"
      case "partial": return name + " partially ready"
      default: return name + " not verified"
      }
    }.joined(separator: " · ")
    if action == "aiStatus" && state == "absent" {
      return ["absent": "yes", "error": "No installation found on " + label + ". Check the install plan to start again."]
    }
    if action == "aiStatus", installed, !same {
      return ["state": "existing", "hermes": current.contains("hermes") ? "yes" : "no",
              "error": "The saved services or port differ from this plan. No changes were made."]
    }
    guard process.terminationStatus == 0, plan["ok"] as? Bool == true, same else {
      if plan["problem"] as? String == "network_pool" {
        return ["error": "Docker ran out of private networks on " + label + ". Logios couldn’t find two safe ranges for this installation. Review the server’s Docker networks before restarting services."]
      }
      if plan["problem"] as? String == "compose" {
        return ["error": "Docker couldn’t start the installation on " + label + ". Check available disk space and port " + String(port) + "."]
      }
      if state == "model_failed" {
        return ["error": "The starter model download failed. Check Ollama and free disk space on " + label + "."]
      }
      if state == "unhealthy" && same {
        var result = ["error": "Some services on " + label + " aren’t ready.", "details": details]
        if action == "aiStatus", installed, Set(current) == Set(profiles),
          plan["private_https"] as? Bool == false { result["resume"] = "yes" }
        return result
      }
      if let docker = plan["docker"] as? String, docker.isEmpty {
        return ["error": local ? "Open Docker Desktop on this Mac and try again." :
          "Start Docker and install Compose on Linux. Check that your SSH user can run Docker."]
      }
      if state == "error" {
        return ["error": "Couldn’t reach the installer on " + label + (local ? ". Check Docker Desktop and Python 3.9 or later." : ". Check SSH access and Python 3.9 or later.")]
      }
      return ["error": "Check Docker access and port " + String(port) + " on " + label + "."]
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
      checks["Dashboard"] == "up",
      !profiles.contains("hermes") || checks["Hermes"] == "up",
      !profiles.contains("ai") || (checks["Ollama"] == "up" && checks["Hermes"] == "up")
    else { return ["error": "Waiting for services on " + label + ".", "details": details] }
    return ["state": "running", "details": details]
  }
}
