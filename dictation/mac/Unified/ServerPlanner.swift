import SwiftUI

extension SetupView {
  var server: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Connect a Linux server").font(.largeTitle.bold())
      Picker("Method", selection: $plan.serverMethod) {
        ForEach(["SSH", "Tailscale", "Pair locally", "Spare computer"], id: \.self) { Text($0) }
      }
      if plan.serverMethod == "Spare computer" {
        BoardCard("Install Ubuntu Server", "externaldrive") {
          Text(
            "Back up the laptop and USB stick. Flashing erases the selected drive. Verify each disk before writing."
          )
          Link(
            "Download Ubuntu Server",
            destination: URL(string: "https://ubuntu.com/download/server")!)
          Link(
            "Create the USB installer on a Mac",
            destination: URL(string: "https://ubuntu.com/tutorials/create-a-usb-stick-on-macos")!)
          Text(
            "Boot from USB, connect to the network and enable OpenSSH during setup. Use a separate writable drive for pairing."
          )
          Button("Linux is installed") { plan.serverMethod = "Pair locally" }
        }
      } else if plan.serverMethod == "Pair locally" {
        BoardCard("Pair on a trusted network", "network") {
          Text(
            "Save the private helper on a writable drive. On Linux, run python3 -I logios-pair.py from its folder. It expires after 30 minutes."
          )
          Button("Save pairing helper…") { request("export") }
          if !plan.pairingKey.isEmpty {
            Text("Verify the Mac key ID · " + plan.pairingKey).textSelection(.enabled)
            TextField("Six-digit code", text: $plan.pairCode)
            Button("Pair…") { request("pair", value: plan.pairCode) }.disabled(
              plan.pairCode.wholeMatch(of: #/[0-9]{6}/#) == nil)
          }
        }
      } else {
        if plan.serverMethod == "Tailscale" {
          Link(
            "Connect both machines to your tailnet",
            destination: URL(string: "https://tailscale.com/download")!)
          Link(
            "Find my Tailscale address",
            destination: URL(string: "https://login.tailscale.com/admin/machines")!)
        }
        Text(
          "Verify the host key independently and sign in once in Terminal. Logios uses your SSH configuration without a password prompt."
        )
        TextField("SSH alias or user@host", text: $plan.host).textFieldStyle(.roundedBorder)
          .onChange(of: plan.host) {
            if plan.host.hasPrefix("ssh ") { plan.host = String(plan.host.dropFirst(4)).boardTrim }
          }
        Button("Check connection and hardware…") { request("check") }.disabled(
          !StackInstall.validHost(plan.host))
      }
      if plan.inventory != .null {
        let data = plan.inventory
        BoardCard(plan.host, "server.rack") {
          LabeledContent("Processor", value: "\(data["cores"].int) cores · \(data["arch"].text)")
          LabeledContent("Available memory", value: "\(data["available"].int) MB")
          LabeledContent("Free disk", value: "\(data["disk"].int) GB")
          LabeledContent("Docker", value: data["docker"].text.or("Not found"))
          LabeledContent("Compose", value: data["compose"].flag ? "Installed" : "Missing")
          LabeledContent("Python 3.9+", value: data["python"].flag ? "Installed" : "Missing")
        }
      }
      if StackInstall.validHost(plan.host) {
        Button(plan.inventory == .null ? "Plan without checking" : "Use this server") {
          plan.stage = .tools
        }
        Button("Connect to existing dashboard…") { request("openStack") }
      }
      Button("Use existing services") {
        plan.host = ""
        plan.stage = .tools
      }
    }
  }
  var stack: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Review installation").font(.largeTitle.bold())
      BoardCard(plan.targetLabel, "server.rack") {
        TextField("SSH alias · leave empty for local Docker", text: $plan.host)
        Text(
          "Dashboard port \(plan.split && !plan.host.isEmpty ? "19887" : "8787") · Docker 28+, Compose and Python 3.9+"
        )
        if !plan.host.isEmpty {
          Toggle("Use separate ports 19887 and 19679", isOn: $plan.split)
          Toggle("Remember this address", isOn: $plan.remember)
          Toggle("Open at launch", isOn: $plan.startup)
        }
        ForEach(StackInstall.names.keys.sorted(), id: \.self) { profile in
          Toggle(
            StackInstall.names[profile] ?? profile,
            isOn: Binding(
              get: { plan.profiles.contains(profile) },
              set: { enabled in
                if enabled {
                  if profile == "ai" { plan.profiles.remove("hermes") }
                  if profile == "hermes" { plan.profiles.remove("ai") }
                  plan.profiles.insert(profile)
                } else {
                  plan.profiles.remove(profile)
                }
              }))
        }
        if plan.profiles.contains("ai") {
          Toggle("Download Qwen starter models · several GB", isOn: $plan.starter)
        }
        if plan.profiles.contains("automation") {
          Link(
            "Review n8n terms before installing",
            destination: URL(string: "https://docs.n8n.io/sustainable-use-license/")!)
        }
        Text(
          "Empty selection installs the dashboard alone. Allow about 20 GB free and 12 GB available memory for the full starter stack. Existing installations are preserved."
        ).foregroundStyle(.secondary)
        HStack {
          Button("Check install plan…") { request("aiPlan") }
          Button("Check status…") { request("aiStatus") }
        }
        if plan.result["state"] == "ready" {
          Button("Approve and install…") { request("aiInstall") }.buttonStyle(.borderedProminent)
        }
        if plan.result["resume"] == "yes" {
          Button("Start saved services…") { request("aiResume") }
        }
        if plan.result["planAccess"] == "update" && plan.profiles.isEmpty {
          Button("Update dashboard…") { request("aiUpdate") }
        }
        if plan.result["state"] == "existing" {
          Text("Already installed. Open the dashboard to manage it.")
        }
        if !plan.result["error"].text.isEmpty {
          Text(plan.result["error"].text).foregroundStyle(.orange).textSelection(.enabled)
        }
        if !plan.result["details"].text.isEmpty { Text(plan.result["details"].text) }
        Button("Open in Logios…") { request("openStack") }
        Button("Open AI defaults…") { request("openStack", section: "models") }
      }
      if !plan.host.isEmpty
        && (plan.result["hermes"] == "yes"
          || (plan.result["state"] == "running" && plan.profiles.contains("hermes")))
      {
        hermes
      }
      BoardCard("Manual setup", "terminal") {
        Button("Extract setup files…") { request("installer") }
        if plan.host.isEmpty || StackInstall.validHost(plan.host) {
          let target = plan.host.isEmpty ? "" : " --ssh " + plan.host
          let options =
            " --services " + plan.profileList
            + (plan.starter && plan.profiles.contains("ai") ? " --starter-models" : "")
            + (plan.split && !plan.host.isEmpty ? " --port 19887 --n8n-port 19679" : "")
          Text(
            "Run separately from the extracted folder. Check the plan before applying. Keep the connect link private."
          )
          Text(
            "python3 logios.py agent plan\(target)\(options)\npython3 logios.py agent apply\(target)\(options)\npython3 logios.py agent status\(target)\npython3 logios.py connect\(target)"
          ).textSelection(.enabled).font(.body.monospaced())
        }
      }
    }
  }
  var hermes: some View {
    BoardCard("Hermes provider", "bubble.left") {
      Picker("Provider", selection: $plan.provider) {
        ForEach(StackInstall.providers, id: \.self) { Text($0) }
      }.disabled(!plan.auth["session"].text.isEmpty)
      if plan.provider == "nous" {
        Link(
          "Link ChatGPT in Nous Portal",
          destination: URL(string: "https://portal.nousresearch.com/")!)
        Text("Verify plan sharing and model eligibility in Nous. Other usage may incur fees.")
      }
      if !plan.auth["error"].text.isEmpty { Text(plan.auth["error"].text).foregroundStyle(.orange) }
      switch plan.auth["phase"].text {
      case "device":
        Text(plan.auth["code"].text).font(.title.monospaced()).textSelection(.enabled)
        Button("Open provider") { board.open(plan.auth["url"].text) }
      case "waiting", "saving", "authorized": ProgressView()
      case "models":
        Picker("Model", selection: $plan.modelIndex) {
          ForEach(plan.auth["models"].list.indices, id: \.self) { i in
            Text(plan.auth["models"].list[i].text).tag(i)
          }
        }
        Button("Save model and restart Hermes…") {
          if confirmAction(
            "Restart Hermes on \(plan.host)?", "The selected model becomes the gateway default.",
            "Save and restart")
          {
            request("hermesSave")
          }
        }
      case "connected": Label("Connected", systemImage: "checkmark.circle")
      default:
        if HermesLogin.domains[plan.provider] != nil {
          Button("Sign in…") { request("hermesStart") }
        }
        Button("Choose provider in Terminal…") { request("hermesProvider") }
      }
      if !plan.auth["session"].text.isEmpty {
        Button("End sign-in") {
          board.dashboard?.setup.stopLogin()
          plan.auth = .null
        }
      }
    }.task(id: plan.auth["session"].text) {
      let session = plan.auth["session"].text
      guard !session.isEmpty, let setup = board.dashboard?.setup else { return }
      while session == plan.auth["session"].text && !Task.isCancelled {
        do {
          try await Task.sleep(for: .seconds(1))
          guard !plan.busy else { continue }
          let response = try await setup.perform(plan.request("hermesStatus"))
          guard session == plan.auth["session"].text else { return }
          plan.auth = response
          if ["connected", "failed"].contains(response["phase"].text) { return }
        } catch {
          board.report(error)
          return
        }
      }
    }
  }
  func request(_ action: String, value: String? = nil, section: String? = nil) {
    guard local, let dashboard = board.dashboard else { return }
    var payload = plan.request(action)
    if let value { payload["value"] = value }
    payload["section"] = section
    perform {
      let result = try await dashboard.setup.perform(payload)
      plan.message = result["error"].text
      switch action {
      case "check", "pair":
        let issue = result["issue"].text
        if !issue.isEmpty {
          let advice = [
            "trust": "Verify the host fingerprint in person, then accept the key in Terminal.",
            "changed": "Stop and verify the changed server key independently.",
            "auth": "Check the SSH alias and key in Terminal.",
            "python": "Install Python 3.9 or later.", "platform": "Choose a Linux server.",
            "pairing": "Check the pairing helper and code, then try again.",
          ]
          plan.message = advice[issue] ?? "Check the network and SSH access, then try again."
        } else {
          if !result["host"].text.isEmpty { plan.host = result["host"].text }
          plan.inventory = result["inventory"]
        }
      case "export": plan.pairingKey = result["key"].text
      case "installer": if result["saved"] == "yes" { plan.message = "Saved Logios Setup." }
      case "hermesStart", "hermesSave": plan.auth = result
      case "aiPlan", "aiStatus", "aiInstall", "aiUpdate", "aiResume":
        plan.message = ""
        plan.result = result
      default: break
      }
    }
  }
}
