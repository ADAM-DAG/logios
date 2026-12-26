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
        print("Failed unified app check:", type(of: error))
        exit(1)
      }
    }
    app.run()
  }

  static func wait(_ dashboard: Dashboard, for condition: String) async throws {
    for _ in 0..<120 {
      if let web = dashboard.web, (try? await web.evaluateJavaScript(condition)) as? Bool == true {
        return
      }
      try await Task.sleep(for: .milliseconds(125))
    }
    print("Dashboard condition timed out:", condition)
    if let web = dashboard.web {
      print(
        try await web.evaluateJavaScript(
          "[document.readyState,document.visibilityState,window.innerWidth,document.body.innerText.slice(0,200)]"
        ) as Any)
    }
    throw AppFailure.timedOut
  }

  static func check() async throws {
    let helper = Companion(
      executable: URL(fileURLWithPath: CommandLine.arguments[1]),
      home: URL(fileURLWithPath: CommandLine.arguments[2]))
    let dashboard = Dashboard(helper)
    defer { dashboard.stop() }
    precondition(Dashboard.isDashboard(URL(string: "http://127.0.0.1:123/")!, port: 123))
    precondition(!Dashboard.isDashboard(URL(string: "http://127.0.0.1:124/")!, port: 123))
    precondition(!Dashboard.isDashboard(URL(string: "https://example.invalid:123/")!, port: 123))
    func click(_ text: String) async throws {
      let selector = "Array.from(document.querySelectorAll('main[aria-label=\"Logios setup\"] button')).find(b => b.innerText.includes('\(text)'))"
      try await wait(dashboard, for: "!!" + selector)
      _ = try await dashboard.web?.evaluateJavaScript(selector + ".click()")
    }
    dashboard.show()
    try await wait(dashboard, for: "document.body.innerText.includes('Where will your tools run?')")
    try await click("Mac + Linux server")
    try await click("I already have Linux")
    try await click("Save pairing helper")
    try await wait(dashboard, for: "document.body.innerText.includes('Code from the laptop')")
    let script = try String(contentsOf: helper.home.appendingPathComponent("logios-pair.py"), encoding: .utf8)
    precondition(script.contains("ssh-ed25519") && !script.contains("PRIVATE KEY"))
    try await click("Change method")
    try await click("This Mac")
    try await click("Set up with my AI agent")
    try await wait(dashboard, for: "document.body.innerText.includes('What would you like AI to help with?')")
    try await wait(dashboard, for: "!!document.querySelector('option[value=chatgpt]')")
    try await click("AI chat")
    try await click("Email AI")
    try await wait(dashboard, for: "document.body.innerText.includes('Change of plans')")
    try await click("Choose plugins")
    try await click("Gitea")
    try await click("Set up tools")
    try await click("Review plan")
    try await wait(dashboard, for: "document.body.innerText.includes('Copy setup plan')")
    try await click("Back")
    try await click("Back")
    try await click("Back")
    try await click("Back")
    try await click("Walk me through it")
    try await click("Skip this step")
    try await wait(dashboard, for: "document.body.innerText.includes('Proofread')")
    try await click("Next")
    try await click("Open dashboard")
    try await wait(dashboard, for: "!!document.querySelector('[aria-label=\"Quick note text\"]')")
    print("First launch offered agent setup and the three-step tutorial.")
    try await wait(dashboard, for: "navigator.userAgent.includes('LogiosMac/1')")
    _ = try await dashboard.web?.evaluateJavaScript("location.hash = '#services'")
    try await wait(dashboard, for: "document.body.innerText.includes('Your services')")
    try await wait(dashboard, for: "document.body.innerText.includes('Dictation & Typo Bouncer')")
    _ = try await dashboard.web?.evaluateJavaScript(
      "document.querySelector('#setting-writing summary').click()")
    try await wait(dashboard, for: "document.body.innerText.includes('Dictation settings')")
    _ = try await dashboard.web?.evaluateJavaScript(
      "document.querySelector('#setting-writing button').click()")
    try await wait(
      dashboard, for: "document.querySelector('#setting-speech button')?.ariaExpanded === 'true'")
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
