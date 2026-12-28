import AppKit
import ApplicationServices
import Carbon

@MainActor enum Insertion {
  @MainActor struct Target {
    let app: NSRunningApplication?
    let field: AXUIElement?
    init(readFocus: Bool = true) {
      app = NSWorkspace.shared.frontmostApplication
      field = readFocus ? focusedField() : nil
    }
    func matches(_ current: AXUIElement?) -> Bool {
      guard let app, app.isActive, !app.isTerminated, let field, let current,
        CFEqual(field, current), NSWorkspace.shared.frontmostApplication == app
      else { return false }
      var pid: pid_t = 0
      return AXUIElementGetPid(current, &pid) == .success && pid == app.processIdentifier
    }
  }

  static func focusedField() -> AXUIElement? {
    guard AXIsProcessTrusted() else { return nil }
    var value: CFTypeRef?
    let system = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(system, 0.12)
    guard
      AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &value)
        == .success,
      let value, CFGetTypeID(value) == AXUIElementGetTypeID()
    else { return nil }
    let field = value as! AXUIElement
    AXUIElementSetMessagingTimeout(field, 0.12)
    return field
  }

  static func secureField(_ field: AXUIElement?) -> Bool {
    if IsSecureEventInputEnabled() { return true }
    guard let field else { return false }
    var role: CFTypeRef?
    let status = AXUIElementCopyAttributeValue(field, kAXSubroleAttribute as CFString, &role)
    switch status {
    case .success: return role as? String == kAXSecureTextFieldSubrole
    case .noValue, .attributeUnsupported: return false
    default: return true // A disappearing or unresponsive editor cannot be checked.
    }
  }

  static func identifiers(at target: Target?) -> [String] {
    guard let field = target?.field, target?.matches(focusedField()) == true, !secureField(field),
      let text = prefix(field, limit: 384)
    else { return [] }
    return EnglishContext.terms(text)
  }

  private static func prefix(_ field: AXUIElement?, limit: Int) -> String? {
    guard let field else { return nil }
    var selection: CFTypeRef?
    var range = CFRange()
    guard
      AXUIElementCopyAttributeValue(field, kAXSelectedTextRangeAttribute as CFString, &selection)
        == .success,
      let selection, CFGetTypeID(selection) == AXValueGetTypeID(),
      AXValueGetValue(selection as! AXValue, .cfRange, &range),
      range.location > 0, range.length == 0
    else { return nil }
    let size = min(limit, range.location)
    var prior = CFRange(location: range.location - size, length: size)
    var value: CFTypeRef?
    guard let index = AXValueCreate(.cfRange, &prior),
      AXUIElementCopyParameterizedAttributeValue(
        field, kAXStringForRangeParameterizedAttribute as CFString, index, &value) == .success
    else { return nil }
    return value as? String
  }

  private static var pending: (items: [NSPasteboardItem], version: Int)?
  static func restorePending() {
    guard let pending else { return }
    self.pending = nil
    restore(pending.items, to: .general, version: pending.version)
  }

  static func copy(_ text: String) {
    let board = NSPasteboard.general
    board.prepareForNewContents(with: .currentHostOnly)
    board.setString(text, forType: .string)
  }

  // Save every representation, including rich text. If the clipboard contains
  // a password or promised file, leave it alone and use direct insertion.
  static func snapshot(_ board: NSPasteboard) -> [NSPasteboardItem]? {
    var saved = [NSPasteboardItem]()
    guard let items = board.pasteboardItems else {
      return (board.types ?? []).isEmpty ? [] : nil
    }
    // Inspect the types of *all* items before asking any clipboard owner for bytes.
    guard items.count <= 32, items.allSatisfy({ item in
      item.types.count <= 32 && item.types.allSatisfy { type in
        let name = type.rawValue.lowercased()
        return !name.contains("concealed") && !name.contains("promis")
          && !name.contains("transient") && !name.contains("password")
      }
    }) else { return nil }
    var remaining = 8 * 1024 * 1024
    for item in items {
      let clone = NSPasteboardItem()
      for type in item.types {
        // AppKit advertises derived encodings that it may not materialize.
        guard let data = item.data(forType: type) else {
          if type.rawValue == "public.utf16-external-plain-text" && item.types.contains(.string) {
            continue
          }
          return nil
        }
        guard data.count <= remaining, clone.setData(data, forType: type) else { return nil }
        remaining -= data.count
      }
      saved.append(clone)
    }
    return saved
  }
  static func restore(_ saved: [NSPasteboardItem], to board: NSPasteboard, version: Int) {
    guard board.changeCount == version else { return }
    board.prepareForNewContents(with: .currentHostOnly)
    if !saved.isEmpty { board.writeObjects(saved) }
  }

  static func pasteEvents() -> (CGEvent, CGEvent)? {
    guard
      let down = CGEvent(
        keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: true),
      let up = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: false)
    else { return nil }
    down.flags = .maskCommand
    // A synthetic key-up with Command still set can leave the entire
    // session holding Command until a physical keypress.
    up.flags = []
    return (down, up)
  }

  private static var modifiersReleased: Bool {
    CGEventSource.flagsState(.combinedSessionState).intersection([
      .maskShift, .maskControl, .maskCommand, .maskAlternate, .maskSecondaryFn,
    ]).isEmpty
  }

  static func safeForAutomaticInsertion(_ text: String, appID: String?) -> Bool {
    guard !text.isEmpty, text.utf8.count <= 64_000 else { return false }
    // A newline can submit a command to a terminal. Leave multiline input
    // and control sequences for deliberate, manual paste in these apps.
    let terminal = [
      "com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty",
      "dev.warp.Warp-Stable", "org.alacritty", "net.kovidgoyal.kitty",
      "com.github.wez.wezterm", "co.zeit.hyper",
    ].contains(appID ?? "")
    return text.unicodeScalars.allSatisfy { scalar in
      if scalar == "\n" || scalar == "\r" || scalar == "\t" { return !terminal }
      return scalar.properties.generalCategory != .control
        && (!terminal || !CharacterSet.newlines.contains(scalar))
    }
  }

  private static func settable(_ field: AXUIElement) -> Bool {
    var writable = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(
      field, kAXSelectedTextAttribute as CFString, &writable) == .success && writable.boolValue
  }

  static func deliver(_ text: String, to target: Target?, automatic: Bool, formatted: Bool) async
    -> String
  {
    // Let the user finish releasing modifiers before posting the paste.
    for _ in 0..<24 {
      if modifiersReleased { break }
      try? await Task.sleep(for: .milliseconds(15))
      if Task.isCancelled { return "Cancelled" }
    }
    guard !Task.isCancelled else { return "Cancelled" }
    if IsSecureEventInputEnabled() { return "Secure field • use Copy Last" }
    guard automatic, AXIsProcessTrusted() else {
      copy(text)
      return "Copied • press ⌘V"
    }
    guard let target, let app = target.app, let field = focusedField(), target.matches(field)
    else { return "Focus changed • use Copy Last" }
    guard !secureField(field) else { return "Secure field • use Copy Last" }
    guard modifiersReleased else { return "Keys held • use Copy Last" }
    let insertion =
      formatted ? WritingStyle.atCaret(text, after: prefix(field, limit: 1)?.last) : text
    guard safeForAutomaticInsertion(insertion, appID: app.bundleIdentifier) else {
      return "Review text • use Copy Last"
    }
    restorePending()
    // Prefer the exact text control. This neither reads the clipboard nor
    // posts a keyboard event. Do not retry an ambiguous write as a paste.
    if settable(field) {
      guard target.matches(focusedField()), !secureField(field), modifiersReleased else {
        return "Focus changed • use Copy Last"
      }
      let result = AXUIElementSetAttributeValue(
        field, kAXSelectedTextAttribute as CFString, insertion as CFString)
      if result == .success { return "Inserted" }
      if result != .attributeUnsupported && result != .notImplemented {
        return "Use Copy Last Transcript"
      }
    }
    guard CGPreflightPostEventAccess(), let (down, up) = pasteEvents() else {
      return "Use Copy Last Transcript"
    }
    let board = NSPasteboard.general
    let oldVersion = board.changeCount
    guard let previous = snapshot(board), board.changeCount == oldVersion else {
      return "Use Copy Last Transcript"
    }
    guard target.matches(focusedField()), !secureField(field), modifiersReleased,
      board.changeCount == oldVersion else { return "Focus changed • use Copy Last" }
    board.prepareForNewContents(with: .currentHostOnly)
    let payload = NSPasteboardItem()
    let marker = NSPasteboard.PasteboardType("app.logios.temporaryInsertion")
    let nonce = UUID().uuidString
    payload.setString(nonce, forType: marker)
    payload.setString(insertion, forType: .string)
    payload.setData(Data(), forType: .init("org.nspasteboard.TransientType"))
    payload.setData(Data(), forType: .init("org.nspasteboard.ConcealedType"))
    let prepared = board.changeCount
    guard board.writeObjects([payload]) else {
      restore(previous, to: board, version: prepared)
      return "Use Copy Last Transcript"
    }
    let version = board.changeCount
    // Do not read or replace something the user just copied.
    guard board.string(forType: marker) == nonce else { return "Use Copy Last Transcript" }
    guard target.matches(focusedField()), !secureField(field), modifiersReleased,
      board.changeCount == version
    else {
      restore(previous, to: board, version: version)
      return "Focus changed • use Copy Last"
    }
    down.postToPid(app.processIdentifier)
    up.postToPid(app.processIdentifier)
    pending = (previous, version)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) {
      if pending?.version == version { restorePending() }
    }
    return "Pasted"
  }
}
