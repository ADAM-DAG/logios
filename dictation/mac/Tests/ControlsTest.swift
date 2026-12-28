import AVFoundation
import AppKit
import AudioToolbox
import Carbon

@main
struct Check {
  @MainActor static func main() throws {
    let draft = LiveDraft(server: ServerEditor(host: "example.invalid")!, accurate: true)
    var snapshots = 0
    func silentSnapshot() -> VoiceBuffer {
      snapshots += 1
      return VoiceBuffer()
    }
    draft.update(seconds: 7.99, snapshot: silentSnapshot)
    precondition(snapshots == 0)
    draft.update(seconds: 8, snapshot: silentSnapshot)
    draft.update(seconds: 8.1, snapshot: silentSnapshot)
    precondition(snapshots == 1 && draft.ready == nil)
    draft.cancel()
    draft.update(seconds: 40, snapshot: silentSnapshot)
    precondition(snapshots == 1 && draft.ready == nil)
    do {
      let entries = [
        Entry(spelling: "ASUS TUF", aliases: ["Asus stuff", "Asus tough", "Asus T U F"]),
        Entry(spelling: "ASUS"),
        Entry(spelling: "Nymble", aliases: ["nim bull", "nymblee"]),
        Entry(spelling: "C++", aliases: ["see plus plus"]),
        Entry(spelling: "Αθήνα", aliases: ["αθή να"]),
        Entry(spelling: "my sign off", snippet: "Thanks,\nSam"),
      ]
      let vocabulary = try Vocabulary(entries)
      for (raw, expected) in [
        ("ASUS STUFF and Asus Tough, Asus t u f.", "ASUS TUF and ASUS TUF, ASUS TUF."),
        ("asus  stuff, Asus-tuf. asus laptop", "ASUS TUF, ASUS TUF. ASUS laptop"),
        (
          "my stuff is tough. NymbleeX and anim bull.", "my stuff is tough. NymbleeX and anim bull."
        ),
        ("Nim bull's nymblee, αθή να, see plus plus.", "Nymble's Nymble, Αθήνα, C++."),
        (
          "a@nymblee.nl https://example.com/?q=nymblee /nymblee `nymblee` nymblee.dev",
          "a@nymblee.nl https://example.com/?q=nymblee /nymblee `nymblee` nymblee.dev"
        ),
        ("My sign off!", "Thanks,\nSam"),
        ("Please change my sign off.", "Please change my sign off."),
      ] {
        for mode in [WritingStyle.formatted, .clean] {
          let result = vocabulary.apply(raw, style: mode)
          precondition(result == expected, "Unexpected dictionary output \\(result)")
        }
        precondition(vocabulary.apply(raw, style: .verbatim) == raw)
      }
      precondition(
        (try? Vocabulary(entries + [Entry(spelling: "other", aliases: ["Asus Stuff"])])) == nil)
      precondition(vocabulary.apply("Nice work, nim bull.", style: .casual) == "Nice work, Nymble")
      precondition(vocabulary.apply("First. Second.", style: .casual) == "First. Second.")
      precondition(vocabulary.apply("Does that work?", style: .casual) == "Does that work?")
      precondition(vocabulary.apply("My sign off.", style: .casual) == "Thanks,\nSam")
      let storage = FileManager.default.temporaryDirectory.appendingPathComponent(
        UUID().uuidString + ".json")
      defer { try? FileManager.default.removeItem(at: storage) }
      let key = UUID().uuidString
      let prefs = UserDefaults(suiteName: key)!
      defer { prefs.removePersistentDomain(forName: key) }
      let library = Library(file: storage, defaults: prefs)
      try library.update(entries[0])
      let saved = try Vocabulary.read(from: storage)
      precondition(saved.entries == [entries[0]])
      var changed = entries[0]
      changed.aliases.append("another spelling")
      try library.update(changed)
      precondition(library.vocabulary.apply("another spelling", style: .clean) == "ASUS TUF")
      try library.update(changed, remove: true)
      precondition(library.vocabulary.entries.isEmpty)
      let item = DictationResult(raw: "sample", text: "sample", style: .clean, source: "fixture")
      library.record(item)
      library.record(item)
      precondition(library.recent.count == 1)
      library.remember = true
      for _ in 0..<12 { library.record(item) }
      precondition(library.recent.count == 10)
      library.remember = false
      precondition(library.recent.count == 1)
      library.clear()
      precondition(library.recent.isEmpty)
      try Data("invalid".utf8).write(to: storage)
      precondition((try? library.update(changed)) == nil)
      let preserved = try Data(contentsOf: storage)
      precondition(preserved == Data("invalid".utf8))
      print("Dictionary, snippets, persistence and history checks passed.")
    }
    do {
      let key = UUID().uuidString
      let prefs = UserDefaults(suiteName: key)!
      let folder = FileManager.default.temporaryDirectory.appendingPathComponent(
        key, isDirectory: true)
      defer {
        prefs.removePersistentDomain(forName: key)
        try? FileManager.default.removeItem(at: folder)
      }
      let sample = TestSample(
        recorded: Date(), audio: Data(repeating: 32, count: 512), duration: 1, language: "en",
        style: "Formatted", version: "fixture", transcript: "Synthetic recording", draft: "Edited",
        output: "Final", status: "Test")
      let store = TestSamples(prefs: prefs, directory: folder, limit: 1500)
      precondition(!store.enabled)
      store.save(sample, session: nil)
      precondition(!FileManager.default.fileExists(atPath: folder.path))
      store.setEnabled(true)
      let session = store.session!
      store.save(sample, session: session)
      precondition(store.warning == nil)
      func files() throws -> [URL] {
        try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
      }
      let first = try files().first!
      let restored = try PropertyListDecoder().decode(
        TestSample.self, from: Data(contentsOf: first))
      precondition(
        restored.audio == sample.audio && restored.output == "Final"
          && restored.transcript == "Synthetic recording")
      for (url, mode) in [(folder, 0o700), (first, 0o600)] {
        let attr = try FileManager.default.attributesOfItem(atPath: url.path)
        precondition(attr[.posixPermissions] as? Int == mode)
      }
      store.setEnabled(false)
      store.save(sample, session: session)
      store.setEnabled(true)
      store.save(sample, session: session)
      let unchanged = try files()
      precondition(unchanged == [first])
      store.save(sample, session: store.session)
      let rotated = try files()
      precondition(rotated.count == 1 && rotated != [first])
      let unrelated = folder.appendingPathComponent("notes.txt")
      try Data("keep".utf8).write(to: unrelated)
      store.expire(now: Date().addingTimeInterval(8 * 86400))
      let expired = try files()
      precondition(expired.map(\.lastPathComponent) == [unrelated.lastPathComponent])
      let pending = store.session
      store.save(sample, session: pending)
      try store.clear()
      store.save(sample, session: pending)
      let timed = store.session
      prefs.set(Date().timeIntervalSince1970 - 1, forKey: TestSamples.deadline)
      precondition(!store.enabled)
      store.save(sample, session: timed)
      let left = try files()
      precondition(left.map(\.lastPathComponent) == [unrelated.lastPathComponent])
      print("Local testing opt-in, sample round trip, modes, rotation, expiry and clear passed.")
    }
    var g = Gesture()
    precondition(g.press(0, active: false))
    precondition(!g.press(0.1, active: true))
    precondition(!g.release(0.12))
    precondition(g.press(0.25, active: true))
    precondition(!g.release(1.0))
    precondition(g.press(2, active: false))
    precondition(g.release(2.5))
    precondition(!g.release(2.6))
    var fn = FunctionHold(flags: .maskSecondaryFn)
    // Enabling while already held and pressing arrows or modified Fn never starts a recording.
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 0) == nil)
    precondition(fn.sample(flags: [], keyCount: 0) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == nil)
    precondition(fn.sample(flags: [], keyCount: 1) == nil)
    precondition(fn.sample(flags: [.maskCommand, .maskSecondaryFn], keyCount: 1) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == nil)
    precondition(fn.sample(flags: [], keyCount: 1) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == .begin)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == nil)
    precondition(fn.sample(flags: [], keyCount: 1) == .finish)
    precondition(fn.sample(flags: [], keyCount: 1) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == .begin)
    precondition(fn.sample(flags: [.maskSecondaryFn, .maskShift], keyCount: 1) == .cancel)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == nil)
    precondition(fn.sample(flags: [], keyCount: 1) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 1) == .begin)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 2) == .cancel)
    precondition(fn.sample(flags: [], keyCount: 2) == nil)
    precondition(fn.sample(flags: .maskSecondaryFn, keyCount: 2) == .begin)
    precondition(fn.sample(flags: [], keyCount: 3) == .cancel)

    let monitor = FunctionMonitor()
    var events = [FunctionHold.Action]()
    monitor.action = { events.append($0) }
    monitor.enable(true)
    monitor.sample(flags: [], keyCount: 0)
    monitor.startTest()
    monitor.sample(flags: .maskSecondaryFn, keyCount: 0)
    precondition(monitor.test == .held)
    monitor.sample(flags: [], keyCount: 0)
    precondition(monitor.test == .passed)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 0)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 1)
    precondition(monitor.test == .chord)
    monitor.sample(flags: [], keyCount: 1)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 1)
    monitor.endTest()
    monitor.sample(flags: [], keyCount: 1)
    precondition(events.isEmpty && monitor.test == .idle)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 1)
    monitor.enable(true)
    monitor.sample(flags: [], keyCount: 1)
    monitor.sample(flags: .maskSecondaryFn, keyCount: 1)
    monitor.enable(false)
    monitor.sample(flags: [], keyCount: 1)
    precondition(!monitor.installed && events == [.begin, .finish, .begin, .cancel])
    let builtIn = Microphone(
      id: "mac", name: "Built-in", transport: kAudioDeviceTransportTypeBuiltIn)
    let headset = Microphone(
      id: "bt", name: "Wireless", transport: kAudioDeviceTransportTypeBluetooth)
    let usb = Microphone(id: "usb", name: "Desk", transport: kAudioDeviceTransportTypeUSB)
    let devices = [headset, usb, builtIn]
    precondition(
      Microphone.resolve("auto", devices: devices, system: "bt", closed: false) == builtIn)
    precondition(
      Microphone.resolve("auto", devices: devices, system: "bt", closed: true) == headset)
    precondition(Microphone.resolve("auto", devices: devices, system: "usb", closed: false) == usb)
    precondition(
      Microphone.resolve("system", devices: devices, system: "bt", closed: false) == headset)
    precondition(Microphone.resolve("usb", devices: devices, system: "bt", closed: false) == usb)
    precondition(
      Microphone.resolve("missing", devices: devices, system: "bt", closed: false) == nil)
    var audio = VoiceBuffer()
    let quiet = [Int16](repeating: 500, count: 16000)
    quiet.withUnsafeBytes { audio.append($0) }
    precondition(audio.seconds == 1 && audio.peak == 500)
    let wav = audio.wav()
    precondition(
      wav.count == 32044
        && wav.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 44, as: Int16.self) } == 2000)
    let path = FileManager.default.temporaryDirectory.appendingPathComponent(
      UUID().uuidString + ".wav")
    defer { try? FileManager.default.removeItem(at: path) }
    try wav.write(to: path)
    let decoded = try AVAudioFile(forReading: path)
    precondition(
      decoded.length == 16000 && decoded.processingFormat.sampleRate == 16000
        && decoded.processingFormat.channelCount == 1)
    [Int16.min, 0, Int16.max].withUnsafeBytes { audio.append($0) }
    precondition(audio.peak == 32768 && audio.wav().suffix(6) == Data([0, 128, 0, 0, 255, 127]))
    precondition(!WritingStyle.formatted.serverCleanup(language: "en"))
    precondition(WritingStyle.formatted.serverCleanup(language: "nl"))
    precondition(WritingStyle.clean.serverCleanup(language: "en"))
    precondition(!WritingStyle.verbatim.serverCleanup(language: "en"))
    print("Audio routing, waveform, WAV decoding and English mode passed.")
    let examples = [
      (
        "Um, I think, uh, I think we should move the meeting to, um, Thursday.",
        "I think we should move the meeting to Thursday."
      ),
      (
        "I mean, don't merge it yet. Actually, wait.", "I mean, don't merge it yet. Actually, wait."
      ),
      (
        "Hey Alex, new paragraph, I think, I think I'll be there at 10, new line, thanks, Sam.",
        "Hey Alex,\n\nI think I'll be there at 10.\nThanks, Sam."
      ),
      (
        "Shopping list, bullet point milk, bullet point coffee, bullet point bread.",
        "Shopping list:\n• Milk\n• Coffee\n• Bread."
      ),
      (
        "Hoi Lisa, nieuwe Alinea, ik wil, ik wil morgen even bellen, nieuwe regel, groeten, Sam.",
        "Hoi Lisa,\n\nIk wil morgen even bellen.\nGroeten, Sam."
      ),
      (
        "Καλημέρα Μαρία. Νέα παράγραφος. Θα σε πάρω τηλέφωνο αύριο.",
        "Καλημέρα Μαρία.\n\nΘα σε πάρω τηλέφωνο αύριο."
      ),
      ("Logius on git hub, new line, iOS and GitHub.", "Logios on GitHub.\niOS and GitHub."),
      ("Please print a new line. Very, very nice!", "Please print a new line. Very, very nice!"),
      (
        "https://github.com/logius and someone@logius.nl",
        "https://github.com/logius and someone@logius.nl"
      ),
      ("New line, 👋", "👋"),
      ("New line,   ", "New line,   "),
      ("Bullet point milk.", "• Milk."),
    ]
    for (input, expected) in examples {
      let result = WritingStyle.formatted.apply(input)
      precondition(result == expected, "Unexpected output: \(result.debugDescription)")
      precondition(WritingStyle.verbatim.apply(input) == input)
      precondition(WritingStyle.clean.apply(input) == input)
    }
    precondition(WritingStyle.atCaret("Next", after: ".") == " Next")
    precondition(WritingStyle.atCaret("Next", after: " ") == "Next")
    precondition(WritingStyle.atCaret(", next", after: "e") == ", next")
    precondition(WritingStyle.atCaret("Next", after: nil) == "Next")
    precondition(!Insertion.Target(readFocus: false).matches(nil))
    // Both the address bar and the webpage can advertise writable AXTextField.
    let toolbar = ["AXTextField", "AXGroup", "AXToolbar", "AXWindow"]
    precondition(!Insertion.prefersPaste(appID: "com.google.Chrome", roles: toolbar))
    precondition(Insertion.prefersPaste(
      appID: "com.google.Chrome", roles: ["AXTextField", "AXToolbar", "AXWebArea", "AXWindow"]))
    precondition(Insertion.prefersPaste(appID: "com.t3tools.t3code", roles: toolbar))
    for role in ["AXTextArea", "AXTextField"] {
      precondition(Insertion.prefersPaste(
        appID: nil, roles: [role, "AXGroup", "AXWebArea", "AXWindow"]))
    }
    precondition(Insertion.prefersPaste(appID: nil, roles: ["AXTextField", "AXGroup"]))
    precondition(!Insertion.prefersPaste(
      appID: "com.apple.TextEdit", roles: ["AXTextArea", "AXScrollArea", "AXWindow"]))
    let original = NSRange(location: 9, length: 3)
    let moved = NSRange(location: 12, length: 0)
    let replacement = "a🌳"
    precondition(Insertion.matchesInsertion(replacement, before: original, after: moved) {
      $0 == original ? replacement : nil
    })
    precondition(!Insertion.matchesInsertion(replacement, before: original, after: moved) { _ in "abc" })
    precondition(!Insertion.matchesInsertion(replacement, before: original, after: moved) { _ in nil })
    for unchanged in [original, NSRange(location: 9, length: 0), NSRange(location: 12, length: 1)] {
      precondition(!Insertion.matchesInsertion(replacement, before: original, after: unchanged) {
        _ in preconditionFailure("Don't read unrelated text when the caret did not move as expected")
      })
    }
    precondition(Insertion.safeForAutomaticInsertion("A\nB", appID: "com.apple.TextEdit"))
    precondition(Insertion.safeForAutomaticInsertion("plain", appID: "com.apple.Terminal"))
    for text in ["a\r", "a\nb", "a\tb", "a\u{2028}b", "a\u{1b}b"] {
      precondition(!Insertion.safeForAutomaticInsertion(text, appID: "com.apple.Terminal"))
    }
    precondition(!Insertion.safeForAutomaticInsertion("x\u{0}y", appID: nil))
    precondition(!Insertion.safeForAutomaticInsertion("x\u{1b}y", appID: "com.apple.TextEdit"))
    let (press, release) = Insertion.pasteEvents()!
    precondition(press.type == .keyDown && press.flags.contains(.maskCommand))
    precondition(release.type == .keyUp && !release.flags.contains(.maskCommand))
    precondition(release.getIntegerValueField(.keyboardEventKeycode) == kVK_ANSI_V)
    let board = NSPasteboard.withUniqueName()
    defer { board.releaseGlobally() }
    let item = NSPasteboardItem()
    item.setString("Before", forType: .string)
    item.setData(Data([42, 43]), forType: .rtf)
    precondition(board.writeObjects([item]))
    let snap = Insertion.snapshot(board)!
    board.clearContents()
    board.setString("During", forType: .string)
    Insertion.restore(snap, to: board, version: board.changeCount)
    precondition(board.string(forType: .string) == "Before")
    precondition(board.data(forType: .rtf) == Data([42, 43]))
    let version = board.changeCount
    board.clearContents()
    board.setString("New copy", forType: .string)
    Insertion.restore(snap, to: board, version: version)
    precondition(board.string(forType: .string) == "New copy")
    board.clearContents()
    board.setData(Data(), forType: .init("org.nspasteboard.ConcealedType"))
    precondition(Insertion.snapshot(board) == nil)
    for type in ["com.apple.pasteboard.promised-file-url", "org.nspasteboard.TransientType", "com.password.manager"] {
      board.clearContents()
      board.setData(Data(), forType: .init(type))
      precondition(Insertion.snapshot(board) == nil)
    }
    let c = Connection(
      endpoint: URL(string: "https://example.invalid/transcribe")!, token: "test",
      certificate: Data())
    precondition(c.identifier != Connection(endpoint: c.endpoint, token: "other", certificate: Data()).identifier)
    precondition(c.identifier != Connection(endpoint: c.endpoint, token: c.token, certificate: Data([1])).identifier)
    let req = c.request(Data("fixture".utf8), language: "nl", clean: false, accurate: true)
    let body = String(decoding: req.httpBody!, as: UTF8.self)
    precondition(body.contains("name=\"language\"\r\n\r\nnl"))
    precondition(body.contains("name=\"transcript_mode\"\r\n\r\nverbatim"))
    precondition(body.contains("name=\"model\"\r\n\r\n2b"))
    let auto = c.request(Data(), language: "", clean: true)
    precondition(!String(decoding: auto.httpBody!, as: UTF8.self).contains("language"))
    precondition(req.value(forHTTPHeaderField: "Authorization") == "Bearer test")
    precondition((try? Transcriber.result("[BLANK_AUDIO]", local: true)) == nil)
    let greek = try Transcriber.result("  Καλημέρα!\n", local: false)
    precondition(greek.text == "Καλημέρα!")
    print("Fn, hotkey, formatting, clipboard, request, silence and Unicode checks passed.")
    guard CommandLine.arguments.contains("--render") else { return }
    _ = NSApplication.shared
    let state = Indicator()
    state.text = "0:12"
    state.listening = true
    state.samples = [
      0.1, 0.3, 0.55, 0.41, 0.24, 0.45, 0.78, 1, 0.69, 0.33, 0.15, 0.42, 0.66, 0.25, 0.1,
    ]
    let view = state.panel.contentView!
    state.panel.setFrame(NSRect(x: 0, y: 0, width: 210, height: 68), display: true)
    view.layoutSubtreeIfNeeded()
    let pixels = view.bitmapImageRepForCachingDisplay(in: view.bounds)!
    view.cacheDisplay(in: view.bounds, to: pixels)
    try pixels.representation(using: .png, properties: [:])!.write(
      to: URL(fileURLWithPath: ".build/hud.png"))
  }
}
