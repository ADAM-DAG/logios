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
        if service?.running == true {
          VStack(alignment: .leading, spacing: 9) {
            ViewThatFits(in: .horizontal) {
              HStack {
                actions(selected)
                Spacer()
              }
              VStack(alignment: .leading, spacing: 8) { actions(selected) }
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
      Text(remote ? "Speech on " + host : "Dashboard speech service")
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

  @ViewBuilder private func actions(_ selected: Bool) -> some View {
    Button(testing ? "Transcribing…" : "Test dictation") {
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
    }.buttonStyle(.borderedProminent).disabled(testing)
    if selected && dashboard.remoteVisible && service?.supportsShortcut == true {
      Text("Used by the Mac shortcut").foregroundStyle(.secondary)
    } else if !selected && (!dashboard.remoteVisible || service?.supportsShortcut == true) {
      Button("Use for Mac dictation…") {
        hub.owner.selectEngine(dashboard.remoteVisible ? .connected : .dashboard)
      }
      .disabled(hub.owner.busy || testing)
    }
  }
}
