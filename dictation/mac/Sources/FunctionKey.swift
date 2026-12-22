import AppKit
import Carbon

/// Fn is a modifier on Apple keyboards. Other keys (including arrows) can also
/// carry the fn flag, so only the dedicated modifier event may start a hold.
struct FunctionHold {
  enum Action { case begin, finish, cancel }
  private(set) var down = false

  mutating func modifier(key: Int64, flags: CGEventFlags) -> Action? {
    guard key == kVK_Function else { return interrupt() }
    let pressed = flags.contains(.maskSecondaryFn)
    guard pressed != down else { return nil }
    if !pressed {
      down = false
      return .finish
    }
    guard flags.intersection([.maskShift, .maskControl, .maskCommand, .maskAlternate]).isEmpty
    else { return nil }
    down = true
    return .begin
  }

  mutating func interrupt() -> Action? {
    guard down else { return nil }
    down = false
    return .cancel
  }
}

/// Listen on the main run loop. No event is consumed, changed or recorded.
@MainActor final class FunctionMonitor {
  private var tap: CFMachPort?
  private var source: CFRunLoopSource?
  private var hold = FunctionHold()
  var action: (FunctionHold.Action) -> Void = { _ in }
  var installed: Bool { tap != nil }

  func enable(_ enabled: Bool) {
    if !enabled {
      interrupt()
      if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
      if let tap { CFMachPortInvalidate(tap) }
      source = nil
      tap = nil
      return
    }
    guard tap == nil else { return }
    let mask: CGEventMask =
      (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
    guard
      let port = CGEvent.tapCreate(
        tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
        eventsOfInterest: mask,
        callback: { _, type, event, context in
          if let context {
            let monitor = Unmanaged<FunctionMonitor>.fromOpaque(context).takeUnretainedValue()
            MainActor.assumeIsolated {
              monitor.receive(type, event)
            }
          }
          return Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque()),
      let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, port, 0)
    else { return }
    self.tap = port
    self.source = source
    CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
    CGEvent.tapEnable(tap: port, enable: true)
  }

  func interrupt() {
    if let event = hold.interrupt() { action(event) }
  }

  private func receive(_ type: CGEventType, _ event: CGEvent) {
    switch type {
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
      interrupt()
      if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
    case .keyDown:
      // Only the fact that Fn became a chord matters, never the typed key.
      interrupt()
    case .flagsChanged:
      if let result = hold.modifier(
        key: event.getIntegerValueField(.keyboardEventKeycode), flags: event.flags)
      {
        action(result)
      }
    default: break
    }
  }
}
