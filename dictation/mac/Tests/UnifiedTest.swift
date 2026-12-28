import AppKit
import BouncerCore
import FoundationModels
import WebKit

@main @MainActor
struct UnifiedTest {
  static func main() {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    Task {
      do {
        try await check()
        exit(0)
      } catch {
        print("Failed unified app check:", type(of: error), (error as NSError).domain, (error as NSError).code)
        exit(1)
      }
    }
    app.run()
  }

  static func wait(_ dashboard: Dashboard, for condition: String) async throws {
    for _ in 0..<120 {
      // CSS animations pause when the display locks. Use the normal skip gesture
      // on each hidden welcome screen, including setup re-entry.
      if let web = dashboard.web, (try? await web.evaluateJavaScript("""
        if (document.visibilityState === 'hidden' && document.querySelector('[data-intro]')) {
          window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))
        }
        if (document.visibilityState === 'hidden') {
          for (const animation of document.getAnimations()) {
            if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish()
          }
        }
        (\(condition))
        """)) as? Bool == true {
        return
      }
      try await Task.sleep(for: .milliseconds(125))
    }
    print("Dashboard condition timed out:", condition)
    if let web = dashboard.web {
      print(
        try await web.evaluateJavaScript(
          "[document.readyState,document.visibilityState,window.innerWidth,document.querySelector('[role=dialog]')?.getAttribute('data-state') ?? '-',document.getAnimations().length]"
        ) as Any)
    }
    throw AppFailure.timedOut
  }

  static func check() async throws {
    let helper = Companion(
      executable: URL(fileURLWithPath: CommandLine.arguments[1]),
      home: URL(fileURLWithPath: CommandLine.arguments[2]))
    let menu = NSMenu()
    Dashboard.installMenus(menu)
    precondition(menu.item(at: 0)?.submenu?.items.last?.keyEquivalent == "q")
    precondition(menu.item(at: 1)?.submenu?.items.first?.keyEquivalent == "w")
    precondition(!HermesLogin.validURL("https://auth.openai.com/codex/device", for: "openai-codex"))
    precondition(!HermesLogin.validURL("https://x.ai@invalid.example", for: "xai-oauth"))
    try await MacTest.recovery(helper)
    let dashboard = Dashboard(helper)
    let controller = Dictation()
    let hub = MacHub(controller, dashboard: dashboard)
    controller.hub = hub
    defer { withExtendedLifetime(controller) {} }
    defer { dashboard.stop() }
    precondition(Dashboard.isDashboard(URL(string: "http://127.0.0.1:123/")!, port: 123))
    precondition(!Dashboard.isDashboard(URL(string: "http://127.0.0.1:124/")!, port: 123))
    precondition(!Dashboard.isDashboard(URL(string: "https://example.invalid:123/")!, port: 123))
    func click(_ text: String) async throws {
      let selector = "Array.from(document.querySelectorAll('main[aria-label=\"Logios setup\"] button')).find(b => b.innerText.includes('\(text)'))"
      try await wait(dashboard, for: "!!" + selector)
      _ = try await dashboard.web?.evaluateJavaScript(selector + ".click()")
    }
    for (target,host,profiles) in [("ssh","","ai"),("mac","lab","ai"),("ssh","-host","ai"),("ssh","lab","--reconfigure"),("ssh","lab","ai,ai"),("ssh","lab","hermes,ai")] {
      let invalid = try? StackInstall(request: ["target":target,"profiles":profiles,"starter":"no"], value:host)
      precondition(invalid == nil)
    }
    let badStarter = try? StackInstall(request:["target":"ssh","profiles":"hermes","starter":"yes"],value:"lab")
    precondition(badStarter == nil)
    let badProvider = try? StackInstall.hermesCommand(host:"lab",provider:"openai-codex;echo",archive:URL(fileURLWithPath:"/tmp/unused"))
    precondition(badProvider == nil)
    let split = try StackInstall(request:["target":"ssh","split":"yes","profiles":"ai,voice","starter":"yes"],value:"lab")
    precondition(split.port == 19887 && !split.local && split.starter)
    let mac = try StackInstall(request:["target":"mac","profiles":"kuma","starter":"no"],value:"")
    precondition(mac.port == 8787 && mac.local && mac.tools == "Uptime Kuma")
    dashboard.show()
    try await wait(dashboard, for: "document.body.innerText.includes('Welcome to Logios')")
    func checkMailApproval(_ view: WKWebView?) async throws {
      guard let view, try await view.callAsyncJavaScript(
        "return (await (await fetch('/api/mail/workspace')).json()).mac",
        arguments: [:], in: nil, contentWorld: .page) as? Bool == true
      else { throw AppFailure.generationFailed }
    }
    try await checkMailApproval(dashboard.web)
    // An isolated test profile has no mailboxes. Exercise the real WebKit prompt
    // and signature check with a nonexistent draft, without touching SMTP.
    func reviewFixture(cancel: Bool) async throws {
      MacTest.approveReview = !cancel
      defer { MacTest.approveReview = false }
      let result = try await dashboard.web?.callAsyncJavaScript("""
        const review = prompt("Logios Mail", JSON.stringify({
          action:"discard", id:"a".repeat(32), account:"b".repeat(20), mailbox:"fixture@example.org",
          to:"example@example.org, person@example.net", cc:"copy@example.org", bcc:"hidden@example.net",
          subject:"Test", text:"Test", kind:"new", base:"fixture", formatting:"c".repeat(64),
          files:[{name:"notes.pdf",size:42,hash:"d".repeat(64)}]
        }));
        if (!review) return 0;
        const chosen = JSON.parse(JSON.parse(review).payload);
        if (chosen.bcc !== "hidden@example.net" || chosen.cc !== "copy@example.org" ||
            chosen.files[0].name !== "notes.pdf" || chosen.files[0].size !== 42 ||
            chosen.formatting !== "c".repeat(64)) return -1;
        return (await fetch("/api/mail/approve", {method:"POST", headers:{"Content-Type":"application/json"}, body:review})).status;
        """, arguments: [:], in: nil, contentWorld: .page)
      guard result as? Int == (cancel ? 0 : 409) else { throw AppFailure.generationFailed }
    }
    try await reviewFixture(cancel: true)
    try await reviewFixture(cancel: false)
    print("Native mail review cancelled, signed and verified against an empty fixture.")
    _ = try await dashboard.web?.evaluateJavaScript("""
      (() => {
        const a = document.createElement('a');
        a.href = '/api/mail/files/fixture/0';
        a.download = 'Fixture.txt';
        document.body.appendChild(a);
        a.click(); a.remove();
      })()
      """)
    let downloaded = helper.home.appendingPathComponent("download-check.txt")
    for _ in 0..<60 {
      if FileManager.default.fileExists(atPath: downloaded.path) { break }
      try await Task.sleep(for: .milliseconds(100))
    }
    guard try String(contentsOf: downloaded, encoding: .utf8) == "Mail download check"
    else { throw AppFailure.generationFailed }
    print("WebKit attachment download matched the saved file.")
    func snapshot(_ name: String) async throws {
      guard let path = ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"],
        let web = dashboard.web else { return }
      try await Task.sleep(for: .milliseconds(500))
      let image = try await web.takeSnapshot(configuration: nil)
      guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
        let png = bitmap.representation(using: .png, properties: [:])
      else { throw AppFailure.generationFailed }
      try png.write(to: URL(fileURLWithPath: path).appendingPathComponent("webkit-" + name + ".png"))
    }
    try await wait(dashboard, for: "document.querySelector('.welcome-mark') && !document.querySelector('[data-intro]')")
    guard let window = dashboard.web?.window else { throw AppFailure.generationFailed }
    window.performClose(nil)
    precondition(!window.isVisible)
    _ = controller.applicationShouldHandleReopen(NSApp, hasVisibleWindows: false)
    precondition(window.isVisible)
    try await snapshot("start")
    try await MacTest.check(controller)
    try await MacTest.capture(window, "welcome", web: dashboard.web)
    try await click("This Mac")
    try await snapshot("assistants")
    try await click("ChatGPT")
    try await snapshot("chatgpt-machine")
    try await click("Use ChatGPT on a server")
    try await panelButton("I already have SSH access")
    try await wait(dashboard, for: "!!document.querySelector('[role=dialog] input[aria-label=\"SSH host\"]')")
    _ = try await dashboard.web?.evaluateJavaScript("""
      const planHost = document.querySelector('[role=dialog] input[aria-label="SSH host"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(planHost, 'lab');
      planHost.dispatchEvent(new Event('input',{bubbles:true}));
      """)
    try await panelButton("Check connection and hardware")
    try await panelButton("Review server install")
    try await panelButton("Check install plan")
    try await panelButton("Install dashboard")
    try await wait(dashboard, for: "document.body.innerText.includes('Open AI defaults on server')")
    try await snapshot("chatgpt-server")
    try await panelButton("Open AI defaults on server")
    for _ in 0..<120 {
      if let other = dashboard.stackView,
        (try? await other.evaluateJavaScript("location.hash === '#services/models' && document.body.innerText.includes('Connect ChatGPT plan') && !window.webkit?.messageHandlers?.linuxSetup")) as? Bool == true { break }
      try await Task.sleep(for:.milliseconds(125))
    }
    guard let server = dashboard.stackView, try await server.evaluateJavaScript("location.hash === '#services/models' && document.body.innerText.includes('Connect ChatGPT plan')") as? Bool == true else { throw AppFailure.generationFailed }
    try await checkMailApproval(server)
    try await MacTest.server(controller, server: server)
    func readings(_ view: WKWebView) async throws -> Bool {
      try await view.callAsyncJavaScript(
        "return (await (await fetch('/api/snapshot')).json()).machines.some(m=>m.id==='connected-mac' && m.stats.memTotal>0 && m.stats.diskTotal>0 && m.stats.cores>0)",
        arguments: [:], in: nil, contentWorld: .page) as? Bool == true
    }
    guard try await !readings(server) else { throw AppFailure.generationFailed }
    dashboard.setSharing(true, with: "lab")
    for _ in 0..<60 {
      if dashboard.sharing == .active { break }
      try await Task.sleep(for:.milliseconds(100))
    }
    guard try await readings(server), MachineStore(home: helper.home).sharing == ["lab"] else {
      throw AppFailure.generationFailed
    }
    hub.machines()
    try await MacTest.capture(window, "sharing")
    dashboard.finishSettings()
    dashboard.disconnectStack()
    guard let invite = try PhoneInvite.request(host: "lab", archive: dashboard.archive, home: helper.home, revoke: false),
          try invite.image().width > 20,
          try PhoneInvite.request(host: "lab", archive: dashboard.archive, home: helper.home, revoke: true) == nil
    else { throw AppFailure.generationFailed }
    let lab = try StackInstall(request: ["target":"ssh", "starter":"no"], value:"lab")
    try await dashboard.openStack(lab, archive: dashboard.archive)
    for _ in 0..<60 {
      if dashboard.sharing == .active && dashboard.stackView?.isLoading == false { break }
      try await Task.sleep(for:.milliseconds(100))
    }
    guard let resumed = dashboard.stackView, try await readings(resumed) else {
      throw AppFailure.generationFailed
    }
    dashboard.setSharing(false, with: "lab")
    for _ in 0..<60 {
      if dashboard.sharing == .off { break }
      try await Task.sleep(for:.milliseconds(100))
    }
    guard try await !readings(resumed), MachineStore(home: helper.home).sharing.isEmpty else {
      throw AppFailure.generationFailed
    }
    print("Opt-in stats, reconnect, persisted host scope and revocation passed.")
    dashboard.disconnectStack()
    try await wait(dashboard, for: "!document.querySelector('[role=dialog]')")
    try await wait(dashboard, for: "document.body.innerText.includes('Manage from this Mac') && document.body.innerText.includes('Reconnect')")
    dashboard.showSetup()
    try await click("ChatGPT")
    print("Direct server plan installs only the dashboard and opens AI defaults.")
    try await click("Use ChatGPT on this Mac")
    try await wait(dashboard, for: "document.body.innerText.includes('Continue with ChatGPT')")
    try await snapshot("assistant")
    try await click("Cancel")
    try await click("Back")
    try await click("Hermes")
    try await wait(dashboard, for: "document.body.innerText.includes('Install Hermes')")
    try await snapshot("hermes")
    func panelButton(_ label: String) async throws {
      let selector = "Array.from(document.querySelectorAll('[role=dialog] button')).find(b => b.innerText.includes('\(label)'))"
      try await wait(dashboard, for: "!!" + selector)
      _ = try await dashboard.web?.evaluateJavaScript(selector + ".click()")
    }
    try await click("Install on server")
    try await wait(dashboard, for: "document.body.innerText.includes('Choose your server')")
    try await snapshot("server")
    try await panelButton("I already have SSH access")
    try await wait(dashboard, for: "!!document.querySelector('[role=dialog] input[aria-label=\"SSH host\"]')")
    _ = try await dashboard.web?.evaluateJavaScript("""
      const labHost = document.querySelector('[role=dialog] input[aria-label="SSH host"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(labHost, 'lab');
      labHost.dispatchEvent(new Event('input', {bubbles:true}));
      """)
    try await panelButton("Check connection and hardware")
    try await panelButton("Review server install")
    func verifyPlanRequired() async throws {
      _ = try await dashboard.web?.evaluateJavaScript("""
        window.blockedInstall = false;
        window.webkit.messageHandlers.linuxSetup.postMessage({
          action: "aiInstall", target:"ssh", value: "lab", starter: "no"
        }).then(reply => window.blockedInstall = !!reply.error);
        void 0
        """)
      try await wait(dashboard, for: "window.blockedInstall")
    }
    try await verifyPlanRequired()
    try await Task.sleep(for: .milliseconds(350))
    try await panelButton("ChatGPT subscription via Nous Portal")
    try await wait(dashboard, for: "document.body.innerText.includes('link ChatGPT to a free Nous account')")
    try await snapshot("hermes-provider")
    try await panelButton("Check install plan")
    try await wait(dashboard, for: "document.body.innerText.includes('Install Hermes') && !!Array.from(document.querySelectorAll('[role=dialog] button')).find(b => b.innerText.trim() === 'Install Hermes')")
    try await snapshot("server-plan")
    try await panelButton("Install Hermes")
    try await wait(dashboard, for: "document.body.innerText.includes('Docker ran out of private networks') && !document.body.innerText.includes('discard-me')")
    try await snapshot("server-error")
    try await panelButton("Check server status")
    try await wait(dashboard, for: "document.body.innerText.includes('Dashboard running · Hermes unavailable') && !document.body.innerText.includes('discard-me')")
    try await snapshot("server-status")
    try await panelButton("Start saved services")
    try await wait(dashboard, for: "document.body.innerText.includes('Hermes is running')")
    try await verifyPlanRequired()
    try await wait(dashboard, for: "!!document.querySelector('[role=dialog] a[href*=link_highlight]') && Array.from(document.querySelectorAll('[role=dialog] button')).some(b=>b.disabled && b.innerText.includes('Sign in with Nous Portal'))")
    try await snapshot("server-connected")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[role=dialog] section input[type=checkbox]').click()")
    print("ChatGPT plan sharing requires explicit confirmation before Nous sign-in.")
    try await panelButton("Sign in with Nous Portal")
    try await wait(dashboard, for: "document.body.innerText.includes('ABCD-1234') && !document.body.innerText.includes('discard-me')")
    try await snapshot("device-code")
    try await wait(dashboard, for: "document.body.innerText.includes('Choose a model') && !!document.querySelector('[role=dialog] option[value=\"1\"]')")
    _ = try await dashboard.web?.evaluateJavaScript("""
      const modelChoice = document.querySelector('[role=dialog] select[aria-label="Hermes model"]');
      if (modelChoice.options.length !== 2 || modelChoice.value !== '' || modelChoice.options[1].text !== 'openai/gpt-6-test' || !Array.from(document.querySelectorAll('[role=dialog] button')).some(b=>b.disabled && b.innerText.includes('Save model'))) throw Error('Unexpected shared model choice');
      modelChoice.value = '1';
      modelChoice.dispatchEvent(new Event('change', {bubbles:true}));
      """)
    try await snapshot("model")
    try await panelButton("Save model and restart Hermes")
    try await wait(dashboard, for: "document.body.innerText.includes('Nous Portal connected')")
    print("Device challenge, model selection, recovery and Mac window controls passed.")
    let startupOption = "Array.from(document.querySelectorAll('[role=dialog] label')).find(l => l.innerText.includes('Open this dashboard on launch'))?.querySelector('input')"
    try await wait(dashboard, for: "!!" + startupOption)
    _ = try await dashboard.web?.evaluateJavaScript("(() => { const box = " + startupOption + "; if (!box.checked) box.click() })()")
    try await panelButton("Open in Logios")
    for _ in 0..<120 {
      if let other = dashboard.stackView,
        (try? await other.evaluateJavaScript("document.body.innerText.length > 100 && !location.hash.includes('ticket=')")) as? Bool == true { break }
      try await Task.sleep(for: .milliseconds(125))
    }
    guard let other = dashboard.stackView, let web = dashboard.web,
      web.isHidden, !other.isHidden,
      other.configuration.websiteDataStore !== web.configuration.websiteDataStore,
      try await other.evaluateJavaScript("document.body.innerText.length > 100 && !window.webkit?.messageHandlers?.linuxSetup && !location.hash.includes('ticket=')") as? Bool == true
    else { throw AppFailure.generationFailed }
    if let path = ProcessInfo.processInfo.environment["TUTORIAL_SHOTS"],
      let container = other.superview, let rep = container.bitmapImageRepForCachingDisplay(in: container.bounds) {
      try await Task.sleep(for: .milliseconds(500))
      let content = try await other.takeSnapshot(configuration: nil)
      container.cacheDisplay(in: container.bounds, to: rep)
      let image = NSImage(size: container.bounds.size)
      image.lockFocus()
      rep.draw(in: container.bounds)
      content.draw(in: other.frame)
      image.unlockFocus()
      if let data = image.tiffRepresentation, let png = NSBitmapImageRep(data:data)?.representation(using:.png,properties:[:]){
        try png.write(to: URL(fileURLWithPath:path).appendingPathComponent("webkit-switcher.png"))
      }
    }
    guard try await other.evaluateJavaScript("""
      navigator.userAgent.includes("LogiosServer/1") &&
        prompt("Logios Dictation","status") === "idle" &&
        prompt("Logios Dictation","install --ssh other") === null
      """) as? Bool == true else { throw AppFailure.generationFailed }
    _ = try await other.evaluateJavaScript("""
      window.addEventListener("logios:dictation", event => window.voiceResult = event.detail);
      prompt("Logios Dictation","install") === "busy"
      """)
    for _ in 0..<100 {
      if try await other.evaluateJavaScript("window.voiceResult === 'ready'") as? Bool == true { break }
      try await Task.sleep(for: .milliseconds(100))
    }
    guard try await other.evaluateJavaScript("window.voiceResult === 'ready'") as? Bool == true
      else { throw AppFailure.generationFailed }
    dashboard.selectStack(false)
    precondition(!web.isHidden && other.isHidden && dashboard.speechHost.isEmpty)
    if (try? await dashboard.speechTest(Data(), host: "lab")) != nil { throw AppFailure.generationFailed }
    try await wait(dashboard, for: "document.body.innerText.includes('Manage from this Mac') && document.body.innerText.includes('Connected')")
    try await snapshot("manager")
    dashboard.selectStack(true)
    precondition(web.isHidden && !other.isHidden && dashboard.speechHost == "lab")
    dashboard.disconnectStack()
    precondition(!web.isHidden && dashboard.stackView == nil)
    try await wait(dashboard, for: "!document.querySelector('[role=dialog]')")
    precondition(ServerSetup.startupHost(helper.home) == "lab")
    web.reload()
    try await wait(dashboard, for: "document.readyState === 'complete' && document.body.innerText.includes('Manage from this Mac') && document.body.innerText.includes('Reconnect')")
    await dashboard.openPreferredDashboard()
    guard dashboard.stackView != nil, web.isHidden else { throw AppFailure.generationFailed }
    dashboard.disconnectStack()
    print("Private server dashboard, startup preference, isolated WebKit, machine switching and disconnect passed.")
    try await wait(dashboard, for: "document.body.innerText.includes('Reconnect')")
    _ = try await web.evaluateJavaScript("Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Add services')).click()")
    try await click("Other provider")
    try await click("Chat and dictation")
    try await snapshot("goal")
    try await click("Create setup plan")
    try await wait(dashboard, for: "document.body.innerText.includes('Your draft setup')")
    try await snapshot("draft")
    try await click("Back")
    try await wait(dashboard, for: "document.body.innerText.includes('Welcome to Logios')")
    print("WebKit connected-model suggestions and return to manual setup passed.")
    try await click("Open existing dashboard")
    try await wait(dashboard, for: "document.querySelector('[role=dialog]')?.innerText.includes('lab')")
    try await snapshot("machines")
    try dashboard.machines.setSharing(true, with: "lab")
    controller.prefs.set("lab", forKey: "dictationHost")
    controller.prefs.set(Transcriber.Route.connected.rawValue, forKey: "route")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[aria-label=\"Forget lab\"]').click()")
    try await wait(dashboard, for: "!document.querySelector('[aria-label=\"Forget lab\"]')")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[role=dialog] [aria-label=Close]').click()")
    try await wait(dashboard, for: "!document.querySelector('[role=dialog]')")
    precondition(ServerSetup.startupHost(helper.home).isEmpty)
    precondition(dashboard.machines.sharing.isEmpty && controller.route == .mac)
    precondition(controller.prefs.string(forKey: "dictationHost") == nil)
    try await click("Change machine")
    try await click("This Mac")
    try await click("Set up manually")
    try await click("Add Linux server")
    try await panelButton("Use Tailscale")
    try await wait(dashboard, for: "document.body.innerText.includes('Connect over Tailscale')")
    try await panelButton("Find my Tailscale address")
    try await panelButton("Next")
    try await wait(dashboard, for: "document.body.innerText.includes('Get your login address')")
    try await snapshot("tail-guide")
    try await panelButton("Next")
    try await panelButton("Return to setup")
    try await wait(dashboard, for: "document.querySelectorAll('[role=dialog]').length === 1")
    _ = try await dashboard.web?.evaluateJavaScript("""
      const hostField = document.querySelector('input[aria-label="SSH host"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(hostField, 'ssh workshop');
      hostField.dispatchEvent(new Event('input',{bubbles:true}));
      """)
    try await wait(dashboard, for: "hostField.value === 'workshop'")
    try await snapshot("tailscale")
    try await panelButton("Check connection and hardware")
    try await wait(dashboard, for: "document.body.innerText.includes('Verify this computer first')")
    try await snapshot("first-login")
    try await panelButton("Compare on Mac")
    try await wait(dashboard, for: "document.body.innerText.includes('Only type yes')")
    try await snapshot("compare")
    try await panelButton("Change method")
    try await panelButton("I already have Linux")
    try await panelButton("Save pairing helper")
    try await wait(dashboard, for: "document.body.innerText.includes('Code from the laptop')")
    let script = try String(contentsOf: helper.home.appendingPathComponent("logios-pair.py"), encoding: .utf8)
    precondition(script.contains("ssh-ed25519") && !script.contains("PRIVATE KEY"))
    try await panelButton("Change method")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[role=dialog] [aria-label=Close]').click()")
    try await wait(dashboard, for: "!document.querySelector('[role=dialog]')")
    try await click("AI chat")
    try await click("Mail in chat")
    try await click("Gitea")
    try await snapshot("selected")
    try await click("Set up tools")
    try await wait(dashboard, for: "!!document.querySelector('option[value=chatgpt]')")
    try await snapshot("configure")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[aria-label=\"Set up Mail\"]').click()")
    try await wait(dashboard, for: "document.body.innerText.includes('Add an inbox')")
    try await snapshot("mail")
    try await panelButton("Back to setup")
    try await wait(dashboard, for: "!!document.querySelector('select[aria-label=Gitea]')")
    _ = try await dashboard.web?.evaluateJavaScript("""
      const tool = document.querySelector('select[aria-label=Gitea]');
      tool.value = 'mac';
      tool.dispatchEvent(new Event('change', {bubbles:true}));
      """)
    try await wait(dashboard, for: "document.body.innerText.includes('Review and install')")
    try await click("This Mac")
    try await snapshot("tools")
    try await panelButton("Use Terminal instead")
    try await panelButton("Save installer folder")
    try await wait(dashboard, for: "document.body.innerText.includes('Installer saved')")
    let folder = helper.home.appendingPathComponent("Logios Setup")
    let attrs = try FileManager.default.attributesOfItem(atPath: folder.path)
    precondition(attrs[.posixPermissions] as? Int == 0o700)
    precondition(FileManager.default.fileExists(atPath: folder.appendingPathComponent("logios.py").path))
    try await snapshot("installer")
    try await panelButton("Save installer folder")
    try await wait(dashboard, for: "document.body.innerText.includes('Choose a writable location')")
    print("Exported the bundled installer privately and refused to overwrite it.")
    try await panelButton("Folder ready")
    try await wait(dashboard, for: "document.body.innerText.includes('agent plan --services gitea')")
    try await snapshot("docker")
    _ = try await dashboard.web?.evaluateJavaScript("Array.from(document.querySelectorAll('[role=dialog] [aria-label=Close]')).at(-1).click()")
    try await wait(dashboard, for: "document.querySelectorAll('[role=dialog]').length === 1")
    _ = try await dashboard.web?.evaluateJavaScript("document.querySelector('[role=dialog] [aria-label=Close]').click()")
    try await wait(dashboard, for: "!document.querySelector('[role=dialog]')")
    try await click("Edit tools")
    try await click("Setup tour")
    try await click("Skip this step")
    try await wait(dashboard, for: "document.body.innerText.includes('Proofread')")
    try await click("Next")
    try await click("Open dashboard")
    try await wait(dashboard, for: "!!document.querySelector('[aria-label=\"Quick note text\"]')")
    dashboard.showSetup()
    try await wait(dashboard, for: "document.body.innerText.includes('Welcome to Logios')")
    try await click("Skip setup")
    try await wait(dashboard, for: "!!document.querySelector('[aria-label=\"Quick note text\"]')")
    print("First launch, tutorial and direct menu re-entry passed.")
    hub.shortcuts()
    dashboard.finishSettings()
    try await MacTest.inboxShortcut(dashboard)
    try await wait(dashboard, for: "navigator.userAgent.includes('LogiosMac/1')")
    _ = try await dashboard.web?.evaluateJavaScript("location.hash = '#services'")
    try await wait(dashboard, for: "!!document.querySelector('#setting-speech')")
    precondition(dashboard.settingsVisible && hub.pane == .services)
    dashboard.configureSpeech()
    try await wait(dashboard, for: "document.querySelector('#setting-speech button')?.ariaExpanded === 'true'")
    try await MacTest.capture(window, "speech-service", web: dashboard.web)
    _ = try await dashboard.web?.evaluateJavaScript(
      "Array.from(document.querySelectorAll('#setting-speech button')).find(b => b.innerText.includes('edit shortcut')).click()")
    precondition(hub.pane == .dictation && dashboard.settingsVisible)
    try await MacTest.capture(window, "sample-ready")
    let sample = try SpeechSample.make()
    guard sample.starts(with: Data("RIFF".utf8)), sample.count > 16000,
      SpeechSample.matches(try await dashboard.speechTest(sample, host: "")),
      !SpeechSample.matches("Unexpected words"),
      (try? await dashboard.dictate(sample, language: "en", host: "other")) == nil
    else { throw AppFailure.generationFailed }
    print("Generated spoken WAV, authenticated sample transcript and host mismatch passed.")
    hub.open(.access)
    try await wait(dashboard, for: "document.body.innerText.includes('Chat access')")
    try await MacTest.capture(window, "chat-access", web: dashboard.web)
    hub.open(.preferences)
    try await wait(dashboard, for: "document.body.innerText.includes('Sign out')")
    try await MacTest.capture(window, "dashboard-preferences", web: dashboard.web)
    _ = try await dashboard.web?.evaluateJavaScript(
      "Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Sign out').click()"
    )
    try await wait(dashboard, for: "document.body.innerText.includes('Sign In to Dashboard')")
    dashboard.signIn()
    try await wait(dashboard, for: "!!document.querySelector('[aria-label=\"Quick note text\"]')")
    print("WebKit sign-in, service hub, sign-out and private re-entry passed.")
    let providers = try await helper.models()
    guard providers.count == 1, let model = providers.first else {
      throw AppFailure.generationFailed
    }
    let writer = ServerProofreader(companion: helper, model: model)
    let proof = try await writer.correct("hello world.", limit: 500, command: .proofread)
    precondition(proof.corrected == "Hello world.")
    do {
      _ = try await writer.correct("Meet at 5.", limit: 500, command: .improveSentences)
      throw AppFailure.generationFailed
    } catch ValidationFailure.protectedTokens {}
    let url = try await helper.speechProvider()
    let speech = try await helper.transcribe(
      Data("placeholder".utf8), provider: url,
      language: "en", clean: true, accurate: true)
    precondition(speech.text == "Sample response." && !speech.local)
    print("Swift-to-Rust proofreading, protected numbers and speech fixture passed.")
    try Data().write(to: helper.home.appendingPathComponent("slow-login"))
    let opening = Task { try await dashboard.openStack(lab, archive: dashboard.archive) }
    let started = helper.home.appendingPathComponent("login-started")
    for _ in 0..<100 {
      if FileManager.default.fileExists(atPath: started.path) { break }
      try await Task.sleep(for: .milliseconds(50))
    }
    guard FileManager.default.fileExists(atPath: started.path),
      dashboard.connecting == "lab", dashboard.stackView == nil, dashboard.canInteract(with: web)
    else { throw AppFailure.generationFailed }
    let before = ContinuousClock.now
    dashboard.disconnectStack()
    do {
      try await opening.value
      throw AppFailure.generationFailed
    } catch is CancellationError {}
    precondition(before.duration(to: .now) < .seconds(2) && dashboard.connecting == nil)
    precondition(dashboard.canInteract(with: web))
    print("A stalled server login stayed cancellable with the Mac dashboard active.")
    if SystemLanguageModel.default.isAvailable {
      let result = try await OnDeviceModel().correct(
        "i have a meeting at 12:30.", limit: 500, command: .proofread)
      precondition(result.corrected.contains("12:30"))
      print("Apple on-device proofreading returned a validated sample.")
    } else {
      print("Skipped local inference. Apple Intelligence is unavailable.")
    }
  }
}
