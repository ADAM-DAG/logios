import AppKit

/// One action per edge. A chord or interruption disarms the hold until Fn comes up.
struct FunctionHold {
  enum Action { case begin, finish, cancel }
  private var pressed: Bool
  private var active = false
  private var keyCount: UInt32

  init(flags: CGEventFlags = [], keyCount: UInt32 = 0) {
    pressed = flags.contains(.maskSecondaryFn)
    self.keyCount = keyCount
  }

  mutating func sample(flags: CGEventFlags, keyCount: UInt32) -> Action? {
    let fn = flags.contains(.maskSecondaryFn)
    let chord = keyCount != self.keyCount
      || !flags.intersection([.maskShift, .maskControl, .maskCommand, .maskAlternate, .maskNumericPad]).isEmpty
    defer {
      pressed = fn
      self.keyCount = keyCount
    }
    if chord { return interrupt() }
    if fn && !pressed {
      active = true
      return .begin
    }
    if !fn && active {
      active = false
      return .finish
    }
    return nil
  }

  mutating func interrupt() -> Action? {
    guard active else { return nil }
    active = false
    return .cancel
  }
}

/// Fn is a modifier. Sample its current state without installing a keyboard
/// event tap. An aggregate key-down count detects chords without reading keys.
@MainActor final class FunctionMonitor: ObservableObject {
  enum Test { case idle, waiting, held, passed, chord }
  @Published private(set) var test: Test = .idle
  private var timer: Timer?
  private var hold = FunctionHold()
  var action: (FunctionHold.Action) -> Void = { _ in }
  var installed: Bool { timer?.isValid == true }

  private static var flags: CGEventFlags { CGEventSource.flagsState(.combinedSessionState) }
  private static var keyCount: UInt32 {
    CGEventSource.counterForEventType(.combinedSessionState, eventType: .keyDown)
  }

  func enable(_ enabled: Bool) {
    guard enabled != installed else { return }
    guard enabled else {
      timer?.invalidate()
      timer = nil
      if let event = hold.interrupt() { receive(event) }
      endTest()
      return
    }
    hold = FunctionHold(flags: Self.flags, keyCount: Self.keyCount)
    let timer = Timer(timeInterval: 1.0 / 30, repeats: true) { [weak self] timer in
      guard let self else { timer.invalidate(); return }
      MainActor.assumeIsolated {
        self.sample(flags: Self.flags, keyCount: Self.keyCount)
      }
    }
    timer.tolerance = 0.005
    self.timer = timer
    RunLoop.main.add(timer, forMode: .common)
  }

  func startTest() {
    guard installed, test == .idle else { return }
    test = .waiting
  }

  func endTest() {
    guard test != .idle else { return }
    _ = hold.interrupt()
    test = .idle
  }

  func sample(flags: CGEventFlags, keyCount: UInt32) {
    guard installed else { return }
    if let event = hold.sample(flags: flags, keyCount: keyCount) { receive(event) }
  }

  private func receive(_ event: FunctionHold.Action) {
    guard test != .idle else { action(event); return }
    switch event {
    case .begin: test = .held
    case .finish: test = .passed
    case .cancel: test = .chord
    }
  }
}
