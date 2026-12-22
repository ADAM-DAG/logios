import AppKit
import ApplicationServices
import Carbon

@MainActor enum Insertion {
  @MainActor struct Target {
    let app: NSRunningApplication?
    let field: AXUIElement?
    init() {
      app = NSWorkspace.shared.frontmostApplication
      field = focusedField()
    }
    func matches(_ current: AXUIElement?) -> Bool {
      guard let app, app.isActive, !app.isTerminated else { return false }
      if let field, let current { return CFEqual(field, current) }
      return field == nil && current == nil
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
    AXUIElementCopyAttributeValue(field, kAXSubroleAttribute as CFString, &role)
    return role as? String == kAXSecureTextFieldSubrole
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
    for item in items {
      let clone = NSPasteboardItem()
      for type in item.types {
        if type.rawValue.localizedCaseInsensitiveContains("concealed")
          || type.rawValue.localizedCaseInsensitiveContains("promis")
        {
          return nil
        }
      }
      for type in item.types {
        // AppKit advertises derived encodings that it may not materialize.
        guard let data = item.data(forType: type) else {
          if type.rawValue == "public.utf16-external-plain-text" && item.types.contains(.string) {
            continue
          }
          return nil
        }
        guard clone.setData(data, forType: type) else { return nil }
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
    let field = focusedField()
    if secureField(field) { return "Secure field • use Copy Last" }
    guard automatic, AXIsProcessTrusted(), CGPreflightPostEventAccess(),
      target?.matches(field) == true, let (down, up) = pasteEvents()
    else {
      copy(text)
      return "Copied • press ⌘V"
    }
    guard modifiersReleased else { return "Keys held • use Copy Last" }
    let insertion =
      formatted ? WritingStyle.atCaret(text, after: prefix(field, limit: 1)?.last) : text
    let board = NSPasteboard.general
    restorePending()
    let oldVersion = board.changeCount
    guard let previous = snapshot(board), board.changeCount == oldVersion else {
      if let field, target?.matches(focusedField()) == true,
        AXUIElementSetAttributeValue(
          field, kAXSelectedTextAttribute as CFString, insertion as CFString) == .success
      {
        return "Inserted"
      }
      return "Use Copy Last Transcript"
    }
    guard target?.matches(focusedField()) == true, !secureField(field) else {
      return "Focus changed • use Copy Last"
    }
    guard board.changeCount == oldVersion, modifiersReleased else {
      return "Use Copy Last Transcript"
    }
    board.prepareForNewContents(with: .currentHostOnly)
    let payload = NSPasteboardItem()
    payload.setString(insertion, forType: .string)
    payload.setData(Data(), forType: .init("org.nspasteboard.TransientType"))
    guard board.writeObjects([payload]) else {
      restore(previous, to: board, version: board.changeCount)
      return "Use Copy Last Transcript"
    }
    let version = board.changeCount
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    pending = (previous, version)
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) {
      if pending?.version == version { restorePending() }
    }
    return "Pasted"
  }
}
