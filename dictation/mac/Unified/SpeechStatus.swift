import Foundation
import SwiftUI

// Generate a known phrase locally. No recorded speech, microphone permission,
// file picker or chat conversation is involved.
enum SpeechSample {
  static let phrase = "Hello, this is a dictation test."

  static func make() throws -> Data {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(
      UUID().uuidString + ".wav")
    defer { try? FileManager.default.removeItem(at: url) }
    let voice = Process()
    voice.executableURL = URL(fileURLWithPath: "/usr/bin/say")
    voice.arguments = [
      "-v", "Samantha", "--file-format=WAVE", "--data-format=LEI16@16000", "-o", url.path, phrase,
    ]
    voice.standardError = FileHandle.nullDevice
    try voice.run()
    voice.waitUntilExit()
    guard voice.terminationStatus == 0 else { throw DictationError.failed }
    return try Data(contentsOf: url)
  }

  static func matches(_ text: String) -> Bool {
    func words(_ input: String) -> [Substring] {
      input.lowercased().split { !$0.isLetter }
    }
    return words(text) == words(phrase)
  }
}

struct SpeechStatus: View {
  @ObservedObject var dashboard: Dashboard
  @ObservedObject var hub: MacHub
  @State private var service: MailApproval.Speech?
  @State private var checking = true
  @State private var testing = false
  @State private var transcript = ""
  @State private var error = ""
  @State private var retry = 0

  private var title: String {
    if checking { return "Checking…" }
    guard let service else { return "Unavailable" }
    if service.running { return service.whisper ? "Whisper is running" : "Connected" }
    if service.status == "down" { return "Offline" }
    return !dashboard.remoteVisible ? "Not connected" : "Not installed"
  }

  var body: some View {
    let host = dashboard.speechHost
    let remote = !host.isEmpty
    let selected =
      remote
      ? hub.owner.route == .connected && hub.owner.prefs.string(forKey: "dictationHost") == host
      : hub.owner.route == .dashboard
    Section {
      HStack {
        Label(title, systemImage: service?.running == true ? "checkmark.circle.fill" : "waveform")
          .foregroundStyle(
            checking ? Color.secondary : service?.running == true ? .green : .primary)
        Spacer()
        if !checking {
          Button(service?.running == true ? "Service settings…" : "Set up dictation…") {
            dashboard.configureSpeech()
          }
        }
        Button {
          retry += 1
        } label: {
          Image(systemName: "arrow.clockwise")
        }
        .help("Check again").accessibilityLabel("Check again").disabled(checking || testing)
      }
      if !checking {
        if service?.running == true && !selected {
          VStack(alignment: .leading, spacing: 9) {
            ViewThatFits(in: .horizontal) {
              HStack {
                actions
                Spacer()
              }
              VStack(alignment: .leading, spacing: 8) { actions }
            }
            if !transcript.isEmpty {
              let matched = SpeechSample.matches(transcript)
              Label(
                matched ? "Sample matched" : "Different transcript",
                systemImage: matched ? "checkmark.circle.fill" : "exclamationmark.triangle"
              )
              .foregroundStyle(matched ? Color.green : .orange)
              Text("“" + transcript + "”").textSelection(.enabled).lineLimit(4)
            }
            if !error.isEmpty { Text(error).foregroundStyle(.orange) }
            if transcript.isEmpty || !SpeechSample.matches(transcript) {
              Text(
                "Test with a generated clip of “" + SpeechSample.phrase
                  + "” Your microphone stays off."
              )
              .foregroundStyle(.secondary).font(.callout)
            }
          }.padding(.vertical, 3)
          if remote && service?.whisper == true && service?.supportsShortcut != true {
            Text("Update this dashboard to use Whisper with your Mac shortcut.").foregroundStyle(
              .secondary)
          }
        } else if service == nil {
          Text("Couldn’t reach the dashboard. Check the connection and try again.").foregroundStyle(
            .secondary)
        }
      }
    } header: {
      Text(remote ? "Dashboard speech on " + host : "Mac dashboard provider")
    }
    .task(id: retry) {
      checking = true
      transcript = ""
      error = ""
      let current = try? await dashboard.speechStatus()
      guard !Task.isCancelled else { return }
      service = current
      checking = false
    }
  }

  @ViewBuilder private var actions: some View {
    Button(testing ? "Transcribing…" : "Test dashboard") {
      let host = dashboard.speechHost
      testing = true
      transcript = ""
      error = ""
      Task {
        defer { testing = false }
        do {
          let sample = try await Task.detached { try SpeechSample.make() }.value
          transcript = try await dashboard.speechTest(sample, host: host)
        } catch {
          self.error =
            "The test didn’t return a transcript. Check the speech service and try again."
        }
      }
    }.disabled(testing)
    if !dashboard.remoteVisible || service?.supportsShortcut == true {
      Button("Use for Mac dictation…") {
        hub.owner.selectEngine(dashboard.remoteVisible ? .connected : .dashboard)
      }
      .disabled(hub.owner.busy || testing)
    }
  }
}

/// A saved pairing alone doesn't mean the separate dictation server is running.
struct PairedSpeechStatus: View {
  let fallback: Bool
  @State private var retry = 0
  @State private var state: Reachability = .checking
  private enum Reachability { case checking, unpaired, unavailable, online }

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 5) {
        switch state {
        case .checking: Text("Checking paired server…")
        case .online:
          Label("Paired server connected", systemImage: "checkmark.circle.fill")
            .foregroundStyle(.green)
        case .unpaired, .unavailable:
          Label(
            state == .unpaired ? "No paired server" : "Paired server unavailable",
            systemImage: "exclamationmark.triangle"
          ).foregroundStyle(.orange)
          Text(fallback ? "Whisper on this Mac can take over." : "Choose another engine or check your pairing.")
            .foregroundStyle(.secondary)
        }
      }
      Spacer()
      Button("Check Again") { retry += 1 }.disabled(state == .checking)
    }
    .task(id: retry) {
      state = .checking
      guard let connection = try? Connection.load() else { state = .unpaired; return }
      let online = await Self.reachable(connection)
      guard !Task.isCancelled else { return }
      state = online ? .online : .unavailable
    }
  }

  static func reachable(_ connection: Connection) async -> Bool {
    guard let url = URL(string: "/health", relativeTo: connection.endpoint)?.absoluteURL else {
      return false
    }
    let session = await SpeechSessions.shared.session(for: connection, preview: true)
    guard let (data, response) = try? await session.data(from: url),
      (response as? HTTPURLResponse)?.statusCode == 200,
      let health = try? JSONDecoder().decode([String: String].self, from: data)
    else { return false }
    return health["status"] == "ok"
  }
}

struct EngineSample: View {
  let app: Dictation
  let route: Transcriber.Route
  let accurate: Bool
  @State private var testing = false
  @State private var result: ResultText?
  @State private var error = ""

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        Text("Use a generated clip. Your microphone stays off.").foregroundStyle(.secondary)
        Spacer()
        Button(testing ? "Transcribing…" : "Test dictation") {
          testing = true
          result = nil
          error = ""
        }.buttonStyle(.borderedProminent)
          .disabled(testing || app.busy || (route == .mac && !Transcriber.offlineReady))
      }
      if let result {
        let engine = name(result)
        let matched = SpeechSample.matches(result.text)
        Label(
          engine + (matched ? " · Sample matched" : " · Different transcript"),
          systemImage: matched ? "checkmark.circle.fill" : "exclamationmark.triangle"
        ).foregroundStyle(matched ? Color.green : .orange)
        Text("“" + result.text + "”").textSelection(.enabled).lineLimit(4)
      }
      if !error.isEmpty { Text(error).foregroundStyle(.orange) }
    }
    .task(id: testing) {
      guard testing else { return }
      defer { testing = false }
      do {
        let sample = try await Task.detached { try SpeechSample.make() }.value
        try Task.checkCancellation()
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".wav")
        guard app.route == route else { return }
        result = try await app.transcribe(
          sample, file: file, language: "en", clean: false, route: route, accurate: accurate)
      } catch {
        self.error = (error as? DictationError)?.rawValue ?? "Couldn’t test this engine."
      }
    }
  }

  private func name(_ result: ResultText) -> String {
    if result.local && route == .auto { return "Whisper on Mac (fallback)" }
    if route.usesPair { return accurate ? "Cohere 2B" : "Cohere Nano" }
    return app.engineName(route, current: true)
  }
}
