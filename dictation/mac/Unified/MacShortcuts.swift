import AppKit
import BouncerCore
import Carbon

enum MacAction: String, CaseIterable, Identifiable {
  case dictate = "Dictate"
  case proofread = "Proofread Selection"
  case improve = "Improve Sentences"
  case dashboard = "Open Dashboard"
  case dictionary = "Dictionary & Snippets"

  var id: Self { self }

  static let defaults: [Self: HotkeyShortcut] = [
    .dictate: .init(keyCode: UInt32(kVK_Space), modifiers: UInt32(controlKey | shiftKey)),
    .proofread: .proofread,
  ]
}

extension HotkeyShortcut {
  init(event: NSEvent) {
    let flags = event.modifierFlags
    var mask = 0
    if flags.contains(.control) { mask |= controlKey }
    if flags.contains(.option) { mask |= optionKey }
    if flags.contains(.shift) { mask |= shiftKey }
    if flags.contains(.command) { mask |= cmdKey }
    self.init(keyCode: UInt32(event.keyCode), modifiers: UInt32(mask))
  }

  var keyName: String? {
    switch Int(keyCode) {
    case kVK_Space: return "Space"
    case kVK_Return: return "Return"
    case kVK_LeftArrow: return "←"
    case kVK_RightArrow: return "→"
    case kVK_UpArrow: return "↑"
    case kVK_DownArrow: return "↓"
    default: break
    }
    let functions = [
      kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9,
      kVK_F10, kVK_F11, kVK_F12, kVK_F13, kVK_F14, kVK_F15, kVK_F16, kVK_F17, kVK_F18, kVK_F19,
      kVK_F20,
    ]
    if let i = functions.firstIndex(of: Int(keyCode)) { return "F\(i + 1)" }
    return translatedName(ascii: false)
  }

  private func translatedName(ascii: Bool) -> String? {
    guard keyCode < 54 else { return nil }
    let input =
      ascii
      ? TISCopyCurrentASCIICapableKeyboardLayoutInputSource()
      : TISCopyCurrentKeyboardLayoutInputSource()
    guard let source = input?.takeRetainedValue(),
      let pointer = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
    else { return nil }
    let data = Unmanaged<CFData>.fromOpaque(pointer).takeUnretainedValue()
    return withExtendedLifetime(source) {
      let layout = UnsafeRawPointer(CFDataGetBytePtr(data)!).assumingMemoryBound(
        to: UCKeyboardLayout.self)
      var state: UInt32 = 0
      var length = 0
      var buffer = [UniChar](repeating: 0, count: 8)
      guard
        UCKeyTranslate(
          layout, UInt16(keyCode), UInt16(kUCKeyActionDisplay), 0,
          UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask), &state,
          buffer.count, &length, &buffer) == noErr, length > 0
      else { return nil }
      let key = String(decoding: buffer.prefix(length), as: UTF16.self)
      return key.rangeOfCharacter(from: .controlCharacters) == nil ? key.uppercased() : nil
    }
  }

  var display: String {
    var result = ""
    for (flag, symbol) in [(controlKey, "⌃"), (optionKey, "⌥"), (shiftKey, "⇧"), (cmdKey, "⌘")]
    where modifiers & UInt32(flag) != 0 { result += symbol }
    return result + (keyName ?? "Key \(keyCode)")
  }

  var warning: String? {
    guard isValid, let name = keyName else {
      return "Use Control, Option or Command with a letter, number or other key."
    }
    // Never intercept normal editing, window commands or the dashboard’s own shortcuts.
    // A non-Latin input source may still route Command through the ASCII
    // layout. Protect both equivalents, including when input sources change.
    let names = [name, modifiers & UInt32(cmdKey) != 0 ? translatedName(ascii: true) : nil]
      .compactMap { $0 }
    if modifiers == cmdKey
      && [
        "0", "A", "C", "F", "H", "J", "K", "M", "N", "O", "P", "Q", "R", "S", "T", "V", "W", "X",
        "Z", ",", ".", "Space", "1", "2", "3", "4",
      ].contains(where: names.contains)
      || modifiers == (cmdKey | shiftKey)
        && ["Z", "3", "4", "5", "6", "W", "Q", "R", "Space"].contains(where: names.contains)
      || modifiers == controlKey && name == "Space"
    {
      return "This shortcut is reserved. Try adding another modifier."
    }
    var symbolic: Unmanaged<CFArray>?
    if CopySymbolicHotKeys(&symbolic) == noErr,
      let list = symbolic?.takeRetainedValue() as? [[String: Any]],
      list.contains(where: {
        ($0[kHISymbolicHotKeyEnabled as String] as? Bool) == true
          && ($0[kHISymbolicHotKeyCode as String] as? UInt32) == keyCode
          && ($0[kHISymbolicHotKeyModifiers as String] as? UInt32) == modifiers
      })
    {
      return "macOS uses this shortcut. Check System Settings → Keyboard → Keyboard Shortcuts."
    }
    return nil
  }
}

// Keep each Carbon registration alive until its replacement has succeeded.
// Registration IDs are never reassigned to another physical key on an edit.
@MainActor
final class MacShortcuts: ObservableObject {
  private let defaults: UserDefaults
  private let keyboard: Shortcut
  private static let key = "macShortcuts.v1"
  @Published private(set) var assigned: [MacAction: HotkeyShortcut]
  @Published private(set) var live: [MacAction: UInt32] = [:]
  @Published private(set) var recording: MacAction?
  @Published private(set) var error: String?
  private var monitor: Any?
  var changed: () -> Void = {}

  init(_ keyboard: Shortcut, defaults: UserDefaults = .standard) {
    self.keyboard = keyboard
    self.defaults = defaults
    if let data = defaults.data(forKey: Self.key),
      let stored = try? JSONDecoder().decode([String: HotkeyShortcut].self, from: data)
    {
      assigned = [:]
      for action in MacAction.allCases {
        if let value = stored[action.rawValue], value.isValid, !assigned.values.contains(value) {
          assigned[action] = value
        }
      }
    } else {
      assigned = MacAction.defaults
    }
  }

  func start() {
    error = nil
    guard keyboard.installHandler() else {
      error = "Keyboard shortcuts couldn’t start. Quit Logios and try again."
      return
    }
    for (action, combo) in assigned where live[action] == nil && combo.warning == nil {
      live[action] = keyboard.bind(combo.keyCode, combo.modifiers)
    }
    changed()
  }

  func title(_ action: MacAction) -> String {
    guard live[action] != nil, let combo = assigned[action] else { return action.rawValue }
    return action.rawValue + "    " + combo.display
  }

  func capture(_ action: MacAction) {
    cancel()
    recording = action
    changed()
    monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
      guard let self, self.recording != nil else { return event }
      if !event.isARepeat { self.receive(event) }
      return nil
    }
  }

  func receive(_ event: NSEvent) {
    guard let recording else { return }
    switch Int(event.keyCode) {
    case kVK_Escape: cancel()
    case kVK_Delete, kVK_ForwardDelete: set(recording, nil)
    default:
      if event.modifierFlags.contains(.function), event.keyCode < 54 {
        error = "Use Fn on its own for hold-to-talk."
        return
      }
      set(recording, HotkeyShortcut(event: event))
    }
  }

  // Carbon consumes our own combinations before the local event monitor.
  func handle(_ id: UInt32, down: Bool) -> MacAction? {
    guard let action = live.first(where: { $0.value == id })?.key else { return nil }
    if let recording {
      if down { set(recording, assigned[action]) }
      return nil
    }
    return action
  }

  func cancel() {
    guard recording != nil || error != nil || monitor != nil else { return }
    if let monitor { NSEvent.removeMonitor(monitor) }
    monitor = nil
    recording = nil
    error = nil
    changed()
  }

  func set(_ action: MacAction, _ combo: HotkeyShortcut?) {
    if let combo {
      if let warning = combo.warning {
        error = warning
        return
      }
      if let other = assigned.first(where: { $0.key != action && $0.value == combo }) {
        error = "\(combo.display) is already used for \(other.key.rawValue)."
        return
      }
    }
    var next = assigned
    next[action] = combo
    apply(next, required: [action])
  }

  func restore() { apply(MacAction.defaults, required: MacAction.allCases) }

  private func apply(_ next: [MacAction: HotkeyShortcut], required: [MacAction]) {
    var updated = live.filter { !required.contains($0.key) }
    var added = [UInt32]()
    for action in required {
      guard let combo = next[action] else { continue }
      if let warning = combo.warning {
        for id in added { keyboard.unbind(id) }
        error = warning
        return
      }
      if let existing = live.first(where: { assigned[$0.key] == combo }) {
        updated[action] = existing.value
      } else if let id = keyboard.bind(combo.keyCode, combo.modifiers) {
        added.append(id)
        updated[action] = id
      } else {
        for id in added { keyboard.unbind(id) }
        error = "\(combo.display) is unavailable. Check other apps and System Settings → Keyboard."
        return
      }
    }
    for id in live.values where !updated.values.contains(id) { keyboard.unbind(id) }
    assigned = next
    live = updated
    let values = Dictionary(uniqueKeysWithValues: next.map { ($0.key.rawValue, $0.value) })
    defaults.set(try? JSONEncoder().encode(values), forKey: Self.key)
    if recording != nil || error != nil { cancel() } else { changed() }
  }

  func stop() {
    cancel()
    keyboard.stop()
    live = [:]
  }
}
