import Foundation

/// One speculative job at a time for a single recording. The server accepts
/// complete files, so back off as the amount of audio in each snapshot grows.
@MainActor final class LiveDraft {
  let server: ServerEditor
  let accurate: Bool
  let expectedPair: String?
  private(set) var ready: Punctuation.Preview?
  private var job: Task<Void, Never>?
  private var next = 8.0

  init(server: ServerEditor, accurate: Bool, expectedPair: String? = nil) {
    self.expectedPair = expectedPair
    self.server = server
    self.accurate = accurate
  }

  func update(seconds: Double, snapshot: () -> VoiceBuffer) {
    guard seconds >= next, job == nil else { return }
    next = seconds + min(45, max(8, seconds * 0.4))
    let audio = snapshot()
    guard audio.peak > 41 else { return }
    job = Task { [weak self, server, accurate, expectedPair, previous = ready] in
      guard ServerEditor.load()?.host == server.host else {
        self?.cancel()
        return
      }
      let draft = await Self.process(audio, server: server, accurate: accurate, previous: previous, expectedPair: expectedPair)
      guard !Task.isCancelled, let self else { return }
      if let draft { self.ready = draft }
      self.job = nil
    }
  }

  func cancel() {
    job?.cancel()
    job = nil
    ready = nil
    next = .infinity
  }

  nonisolated static func process(
    _ audio: VoiceBuffer, server: ServerEditor, accurate: Bool,
    previous: Punctuation.Preview?, expectedPair: String?
  ) async -> Punctuation.Preview? {
    guard !Task.isCancelled,
      let r = try? await Transcriber.remote(
        audio.wav(), language: "en", clean: false,
        accurate: accurate, preview: true, expectedPair: expectedPair), !Task.isCancelled,
      ServerEditor.load()?.host == server.host
    else { return nil }
    let raw = Punctuation.prepared(Corrections.fixed(r.text))
    let words = raw.split(separator: " ")
    guard let last = words.lastIndex(where: { ".?!".contains($0.last ?? " ") }) else { return nil }
    let source = words[...last].joined(separator: " ")
    let review = await Punctuation.process(source, preview: previous, suggest: server.punctuate)
    guard review.status == .reviewed, !Task.isCancelled else { return nil }
    return Punctuation.Preview(source: source, edited: review.text)
  }
}
