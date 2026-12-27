import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

enum DashboardAudio: Sendable {
  case file(URL)
  case recording(VoiceBuffer)

  // Keep the source name and file path on the Mac. The dashboard forwards the
  // multipart body to the selected provider without re-encoding it.
  func multipart() async throws -> (String, Data) {
    switch self {
    case .recording(let buffer):
      guard buffer.seconds > 0 else {
        throw BoardError("No audio recorded. Check your microphone.")
      }
      return Connection.multipart(buffer.wav(), language: "", clean: false, accurate: false)
    case .file(let url):
      let ext = url.pathExtension.lowercased()
      guard url.isFileURL, ext.wholeMatch(of: #/[a-z0-9]{1,8}/#) != nil,
        let type = UTType(filenameExtension: ext), type.conforms(to: .audio),
        (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true
      else { throw BoardError("Choose an audio file such as WAV, M4A or MP3.") }
      let file = try FileHandle(forReadingFrom: url)
      defer { try? file.close() }
      let limit = 15 * 1024 * 1024
      guard let data = try file.read(upToCount: limit + 1), !data.isEmpty, data.count <= limit
      else { throw BoardError("Choose a recording up to 15 MB.") }
      let boundary = UUID().uuidString
      let mime = type.preferredMIMEType ?? "application/octet-stream"
      var body = Data(
        "--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.\(ext)\"\r\nContent-Type: \(mime)\r\n\r\n"
          .utf8)
      body.append(data)
      body.append(Data("\r\n--\(boundary)--\r\n".utf8))
      return ("multipart/form-data; boundary=" + boundary, body)
    }
  }
}

@Observable @MainActor
final class DashboardVoice {
  enum Destination: String {
    case note = "Quick note"
    case ask = "Ask"
  }
  private(set) var destination: Destination?
  private(set) var recorder: Capture?
  private(set) var requesting = false
  @ObservationIgnored private var work: Task<Void, Never>?

  func cancel() {
    work?.cancel()
    work = nil
    _ = recorder?.stop()
    recorder = nil
    destination = nil
    requesting = false
  }

  func record(into target: Destination, on board: NativeBoard) {
    guard destination == nil,
      confirmAction(
        "Dictate into \(target.rawValue)?",
        "Choose Transcribe to send the recording to the speech service on \(board.name). Cancel discards it.",
        "Record")
    else { return }
    destination = target
    requesting = true
    work = Task {
      do {
        guard await AVCaptureDevice.requestAccess(for: .audio) else {
          throw BoardError("Allow Logios to use the microphone in System Settings.")
        }
        try Task.checkCancellation()
        guard board.dashboard?.canInteract(board) == true, board.dashboard?.settingsVisible == false
        else { throw CancellationError() }
        let input = board.dashboard?.hub?.owner.inputSelection ?? "auto"
        guard let mic = Microphone.selected(input, devices: Microphone.list()) else {
          throw BoardError("Select an available microphone in the menu bar.")
        }
        let capture = try Capture(mic)
        try capture.start()
        recorder = capture
        requesting = false
        while !Task.isCancelled {
          try await Task.sleep(for: .milliseconds(500))
          if capture.meter.failed {
            throw BoardError("Recording interrupted. Check your microphone.")
          }
          if capture.elapsed >= 290 {
            throw BoardError("Recording limit reached. Try a shorter message.")
          }
        }
      } catch {
        if !Task.isCancelled {
          cancel()
          board.report(error)
        }
      }
    }
  }

  func transcribe(_ audio: DashboardAudio, into target: Destination, on board: NativeBoard) {
    cancel()
    destination = target
    work = Task {
      defer {
        if !Task.isCancelled {
          destination = nil
          work = nil
        }
      }
      do {
        let (type, body) = try await audio.multipart()
        try Task.checkCancellation()
        guard board.dashboard?.canInteract(board) == true, board.dashboard?.settingsVisible == false
        else { throw CancellationError() }
        let data = try await board.api.data(
          "transcribe", method: "POST", body: body,
          contentType: type, timeout: 250)
        try Task.checkCancellation()
        let text = try JSONDecoder().decode(Payload.self, from: data)["text"].text.boardTrim
        guard !text.isEmpty else { throw BoardError("No speech detected. Try again.") }
        switch target {
        case .note: board.note += (board.note.isEmpty ? "" : " ") + text
        case .ask: board.chat.draft += (board.chat.draft.isEmpty ? "" : " ") + text
        }
      } catch { if !Task.isCancelled { board.report(error) } }
    }
  }
}

struct VoiceControls: View {
  let board: NativeBoard
  let target: DashboardVoice.Destination
  private var voice: DashboardVoice { board.voice }
  var body: some View {
    HStack(spacing: 8) {
      if voice.destination == target {
        if let recorder = voice.recorder {
          Button("Transcribe", systemImage: "stop.fill") {
            voice.transcribe(.recording(recorder.stop()), into: target, on: board)
          }
          TimelineView(.periodic(from: .now, by: 1)) { _ in
            Text(
              Duration.seconds(recorder.elapsed).formatted(
                .time(pattern: .minuteSecond(padMinuteToLength: 1)))
            )
            .monospacedDigit().foregroundStyle(.secondary)
          }
        } else {
          ProgressView().controlSize(.small)
          Text(voice.requesting ? "Waiting for mic…" : "Transcribing…").font(.callout)
        }
        Button("Cancel") { voice.cancel() }
      } else if board.overview["services"].list.contains(where: {
        $0.id == "speech" && $0["status"] == "up"
      }) {
        Button(target == .ask ? "Dictate" : "Record", systemImage: "mic") {
          voice.record(into: target, on: board)
        }.disabled(voice.destination != nil)
        if target == .note {
          Button("Transcribe audio file", systemImage: "waveform") {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.audio]
            panel.message =
              "Send audio to the speech service on \(board.name). Choose a recording up to 15 MB."
            panel.prompt = "Transcribe"
            guard panel.runModal() == .OK, let url = panel.url else { return }
            voice.transcribe(.file(url), into: target, on: board)
          }.labelStyle(.iconOnly).help("Transcribe an audio file").disabled(
            voice.destination != nil)
        }
      } else if target == .note {
        Button("Set up dictation", systemImage: "mic") {
          board.settings(.services, service: "speech")
        }
      }
    }.onDisappear { if voice.destination == target { voice.cancel() } }
  }
}
