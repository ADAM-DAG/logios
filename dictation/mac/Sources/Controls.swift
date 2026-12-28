import AppKit
import Carbon
import SwiftUI

struct Gesture {
  var pressedAt: TimeInterval?
  var ignoreRelease = false
  mutating func press(_ time: TimeInterval, active: Bool) -> Bool {
    guard pressedAt == nil else { return false }
    pressedAt = time
    ignoreRelease = active
    return true
  }
  mutating func release(_ time: TimeInterval) -> Bool {
    defer { pressedAt = nil }
    guard let start = pressedAt, !ignoreRelease else { return false }
    return time - start >= 0.4
  }
}

final class Shortcut {
  private var keys: [UInt32: EventHotKeyRef] = [:]
  private var nextID: UInt32 = 3
  var escape: EventHotKeyRef?
  private var handler: EventHandlerRef?
  var event: (UInt32, Bool) -> Void = { _, _ in }
  private let signature: OSType = 0x4C47_4453
  func install() -> Bool {
    installHandler() && register(UInt32(kVK_Space), UInt32(controlKey | shiftKey), id: 1)
  }

  func installHandler() -> Bool {
    if handler != nil { return true }
    let target = GetApplicationEventTarget()
    var kinds = [
      EventTypeSpec(
        eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
      EventTypeSpec(
        eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased)),
    ]
    let status = InstallEventHandler(
      target,
      { _, event, context in
        guard let event, let context else { return OSStatus(eventNotHandledErr) }
        let sender = Unmanaged<Shortcut>.fromOpaque(context).takeUnretainedValue()
        var id = EventHotKeyID()
        guard
          GetEventParameter(
            event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
            nil, MemoryLayout<EventHotKeyID>.size, nil, &id) == noErr,
          id.signature == sender.signature
        else { return OSStatus(eventNotHandledErr) }
        sender.event(id.id, GetEventKind(event) == kEventHotKeyPressed)
        return noErr
      }, 2, &kinds, Unmanaged.passUnretained(self).toOpaque(), &handler)
    return status == noErr
  }

  private func register(_ code: UInt32, _ flags: UInt32, id: UInt32) -> Bool {
    var ref: EventHotKeyRef?
    let options = id == 1 ? 0 : OptionBits(kEventHotKeyExclusive)
    guard RegisterEventHotKey(code, flags, EventHotKeyID(signature: signature, id: id),
      GetApplicationEventTarget(), options, &ref) == noErr, let ref else { return false }
    keys[id] = ref
    return true
  }

  @MainActor func bind(_ code: UInt32, _ flags: UInt32) -> UInt32? {
    nextID &+= 1
    #if LOGIOS_TEST && LOGIOS_UNIFIED
    return MacTest.bind(.init(keyCode: code, modifiers: flags), id: nextID) ? nextID : nil
    #else
    return register(code, flags, id: nextID) ? nextID : nil
    #endif
  }

  @MainActor func unbind(_ id: UInt32) {
    #if LOGIOS_TEST && LOGIOS_UNIFIED
    MacTest.bindings.removeValue(forKey: id)
    #else
    if let ref = keys.removeValue(forKey: id) { UnregisterEventHotKey(ref) }
    #endif
  }

  @MainActor func stop() {
    cancellable(false)
    #if LOGIOS_TEST && LOGIOS_UNIFIED
    MacTest.bindings.removeAll()
    #else
    for id in Array(keys.keys) { unbind(id) }
    #endif
    if let handler { RemoveEventHandler(handler) }
    handler = nil
  }

  func cancellable(_ active: Bool) {
    if active && escape == nil {
      RegisterEventHotKey(
        UInt32(kVK_Escape), 0, EventHotKeyID(signature: signature, id: 2),
        GetApplicationEventTarget(), 0, &escape)
    } else if !active, let escape {
      UnregisterEventHotKey(escape)
      self.escape = nil
    }
  }
}

@MainActor final class Indicator: ObservableObject {
  @Published var text = ""
  @Published var symbol = "mic.fill"
  @Published var samples = Array(repeating: CGFloat(0.05), count: 15)
  @Published var listening = false
  var dismiss: DispatchWorkItem?
  lazy var panel: NSPanel = {
    let p = NSPanel(
      contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
      defer: false)
    p.backgroundColor = .clear
    p.isOpaque = false
    p.hasShadow = false
    p.hidesOnDeactivate = false
    p.level = .statusBar
    p.ignoresMouseEvents = true
    p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    p.contentView = NSHostingView(rootView: HUD(state: self))
    return p
  }()
  func hide() {
    dismiss?.cancel()
    panel.orderOut(nil)
  }
  func show(_ title: String, _ icon: String, recording: Bool = false, duration: Double? = nil) {
    dismiss?.cancel()
    listening = recording
    text = title
    symbol = icon
    if recording { samples = Array(repeating: 0.05, count: 15) }
    let screen =
      NSScreen.screens.first { NSMouseInRect(NSEvent.mouseLocation, $0.frame, false) }
      ?? NSScreen.main
    guard let frame = screen?.visibleFrame else { return }
    let width = max(
      210,
      (title as NSString).size(withAttributes: [
        .font: NSFont.systemFont(ofSize: 14, weight: .medium)
      ]).width + (recording ? 146 : 92))
    panel.setFrame(
      NSRect(x: frame.midX - width / 2, y: frame.minY + 30, width: width, height: 68), display: true
    )
    panel.orderFrontRegardless()
    if let duration {
      let item = DispatchWorkItem { [weak self] in self?.panel.orderOut(nil) }
      dismiss = item
      DispatchQueue.main.asyncAfter(deadline: .now() + duration, execute: item)
    }
  }
}

struct HUD: View {
  @ObservedObject var state: Indicator
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var body: some View {
    HStack(spacing: 12) {
      if state.symbol == "waveform" && !reduceMotion {
        ProgressView().controlSize(.small).colorScheme(.dark)
      } else {
        Image(systemName: state.symbol).font(.system(size: 15, weight: .medium))
          .foregroundStyle(state.listening ? Color(red: 1, green: 0.35, blue: 0.33) : Color.white)
      }
      if state.listening {
        HStack(spacing: 2) {
          ForEach(0..<15, id: \.self) { i in
            Capsule().frame(width: 2.5, height: max(3, state.samples[i] * 23))
              .animation(reduceMotion ? nil : .linear(duration: 0.065), value: state.samples[i])
          }
        }
      }
      Text(state.text).font(.system(size: 14, weight: .medium)).monospacedDigit().lineLimit(1)
    }
    .foregroundStyle(.white).padding(.horizontal, 18).frame(height: 44)
    .background(.black.opacity(0.94), in: Capsule())
    .overlay(Capsule().strokeBorder(.white.opacity(0.22), lineWidth: 1))
    .shadow(color: .black.opacity(0.25), radius: 5, y: 2)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
