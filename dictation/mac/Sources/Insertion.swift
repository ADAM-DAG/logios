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

  private static func selectionRange(_ field: AXUIElement) -> NSRange? {
    var selection: CFTypeRef?
    var range = CFRange()
    guard
      AXUIElementCopyAttributeValue(field, kAXSelectedTextRangeAttribute as CFString, &selection)
        == .success,
      let selection, CFGetTypeID(selection) == AXValueGetTypeID(),
      AXValueGetValue(selection as! AXValue, .cfRange, &range),
      range.location >= 0, range.length >= 0, range.location < NSNotFound,
      range.length <= Int.max - range.location
    else { return nil }
    return NSRange(location: range.location, length: range.length)
  }

  private static func string(_ field: AXUIElement, in range: NSRange) -> String? {
    var requested = CFRange(location: range.location, length: range.length)
    var value: CFTypeRef?
    guard let index = AXValueCreate(.cfRange, &requested),
      AXUIElementCopyParameterizedAttributeValue(
        field, kAXStringForRangeParameterizedAttribute as CFString, index, &value) == .success
    else { return nil }
    return value as? String
  }

  private static func prefix(_ field: AXUIElement?, limit: Int) -> String? {
    guard let field, let range = selectionRange(field), range.location > 0, range.length == 0
    else { return nil }
    let size = min(limit, range.location)
    return string(field, in: NSRange(location: range.location - size, length: size))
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

  // Chromium accepts AXSelectedText writes in web content without dispatching
  // an edit. Choose one delivery method before writing to avoid duplicates.
  static func prefersPaste(appID: String?, roles: some Sequence<String>) -> Bool {
    if appID == "com.t3tools.t3code" { return true }
    for role in roles {
      switch role {
      case "AXWebArea": return true
      // An ARIA toolbar can itself be inside a webpage.
      case kAXWindowRole, kAXApplicationRole: return false
      default: continue
      }
    }
    // Unknown or deeply nested hierarchy. Use the editor's normal paste path.
    return true
  }

  private static func prefersPaste(in field: AXUIElement, app: NSRunningApplication) -> Bool {
    let deadline = ContinuousClock.now.advanced(by: .milliseconds(70))
    let ancestors = sequence(first: field) { element -> AXUIElement? in
      var parent: CFTypeRef?
      guard ContinuousClock.now < deadline,
        AXUIElementCopyAttributeValue(element, kAXParentAttribute as CFString, &parent) == .success,
        let parent, CFGetTypeID(parent) == AXUIElementGetTypeID()
      else { return nil }
      let next = parent as! AXUIElement
      AXUIElementSetMessagingTimeout(next, 0.06)
      return next
    }
    let roles = ancestors.prefix(32).lazy.map { element in
      var role: CFTypeRef?
      _ = AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &role)
      return role as? String ?? ""
    }
    return prefersPaste(appID: app.bundleIdentifier, roles: roles)
  }

  // AX offsets are UTF-16. Read only the replacement range, never the entire
  // document. A successful AX call or a posted key event isn't evidence of text.
  static func matchesInsertion(
    _ text: String, before: NSRange, after: NSRange, read: (NSRange) -> String?
  ) -> Bool {
    let length = text.utf16.count
    guard length > 0, before.location >= 0, before.location <= Int.max - length,
      after.length == 0, after.location == before.location + length
    else { return false }
    return read(NSRange(location: before.location, length: length)) == text
  }

  private static func confirmed(
    _ text: String, from before: NSRange?, in field: AXUIElement, target: Target
  ) async -> Bool {
    guard let before else { return false }
    // Give the editor time to process its event and publish the new AX state.
    for delay in [20, 40, 80, 160] {
      do { try await Task.sleep(for: .milliseconds(delay)) } catch { return false }
      guard target.matches(focusedField()), !secureField(field) else { return false }
      if let after = selectionRange(field),
        matchesInsertion(text, before: before, after: after, read: { string(field, in: $0) })
      { return true }
    }
    return false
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
    if settable(field), !prefersPaste(in: field, app: app) {
      let before = selectionRange(field)
      guard target.matches(focusedField()), !secureField(field), modifiersReleased else {
        return "Focus changed • use Copy Last"
      }
      let result = AXUIElementSetAttributeValue(
        field, kAXSelectedTextAttribute as CFString, insertion as CFString)
      if result == .success {
        return await confirmed(insertion, from: before, in: field, target: target)
          ? "Inserted" : "Check text • Copy Last"
      }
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
    let before = selectionRange(field)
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
    return await confirmed(insertion, from: before, in: field, target: target)
      ? "Pasted" : "Check text • Copy Last"
  }
}
