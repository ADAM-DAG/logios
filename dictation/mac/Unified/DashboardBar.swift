import AppKit
import SwiftUI

// Keep the machine switcher and settings available during startup and recovery.
final class DashboardBar: NSView {
  private weak var dashboard: Dashboard?
  private let machine = NSPopUpButton(frame: .zero, pullsDown: true)
  private let settings = NSButton()
  private let retry = NSButton()
  private let message = NSTextField(labelWithString: "")
  private let cancel = NSButton()
  private weak var displayedBoard: NativeBoard?
  private var navigation: NSHostingView<BoardNavigation>?
  private var lastMachine: (name: String, remote: Bool)?

  init(_ dashboard: Dashboard, frame: NSRect) {
    self.dashboard = dashboard
    super.init(frame: frame)
    autoresizingMask = [.width, .minYMargin]
    wantsLayer = true
    layer?.backgroundColor = NSColor(white: 0.065, alpha: 1).cgColor
    machine.bezelStyle = .accessoryBarAction
    machine.isBordered = false
    machine.showsBorderOnlyWhileMouseInside = true
    machine.font = .systemFont(ofSize: 13, weight: .medium)
    machine.cell?.lineBreakMode = .byTruncatingMiddle
    machine.setAccessibilityLabel("Switch dashboard")
    addSubview(machine)
    message.textColor = .secondaryLabelColor
    message.lineBreakMode = .byTruncatingTail
    addSubview(message)
    for (button, label, icon, action) in [
      (settings, "Settings", "gearshape", #selector(openSettings)),
      (retry, "Retry", "arrow.clockwise", #selector(Dashboard.retry)),
      (cancel, "Cancel", "xmark", #selector(Dashboard.disconnectStack)),
    ] {
      button.title = label
      button.bezelStyle = .push
      button.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
      button.imagePosition = .imageLeading
      button.target = button == settings ? self : dashboard
      button.action = action
      button.toolTip = label
      button.setAccessibilityLabel(label)
      addSubview(button)
    }
    settings.isBordered = false
    settings.showsBorderOnlyWhileMouseInside = true
    update()
  }

  required init?(coder: NSCoder) { nil }

  @objc private func openSettings() {
    guard let dashboard else { return }
    if dashboard.settingsVisible { dashboard.finishSettings() }
    else { dashboard.hub?.settings() }
  }
  @objc private func machines() { dashboard?.hub?.machines() }
  @objc private func local() { dashboard?.selectStack(false) }
  @objc private func server() { dashboard?.selectStack(true) }
  @objc private func disconnect() { dashboard?.disconnectStack() }

  private func updateMachine(_ dashboard: Dashboard) {
    // Changing panes or connection messages doesn't change these menu items.
    let viewing = dashboard.remoteVisible
    if let lastMachine, lastMachine == (dashboard.stackName, viewing) { return }
    lastMachine = (dashboard.stackName, viewing)
    let name = viewing ? dashboard.stackName : "This Mac"
    let hasStack = dashboard.stackBoard != nil
    machine.removeAllItems()
    func add(_ text: String, _ symbol: String, _ action: Selector?, selected: Bool = false) {
      let item = NSMenuItem(title: text, action: action, keyEquivalent: "")
      item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
      item.target = self
      item.state = selected ? .on : .off
      machine.menu?.addItem(item)
    }
    add(name, viewing ? "server.rack" : "laptopcomputer", nil)
    add("This Mac", "laptopcomputer", #selector(local), selected: !viewing)
    if hasStack {
      add(dashboard.stackName, "server.rack", #selector(server), selected: viewing)
      machine.menu?.addItem(.separator())
      add("Disconnect", "network.slash", #selector(disconnect))
    }
    add("Machines…", "desktopcomputer", #selector(machines))
    machine.toolTip = name + " · Switch dashboard or connect a machine"
    machine.synchronizeTitleAndSelectedItem()
  }

  func update() {
    guard let dashboard else { return }
    updateMachine(dashboard)
    let editing = dashboard.settingsVisible
    settings.title = editing ? "Done" : "Settings"
    settings.image = NSImage(systemSymbolName: editing ? "checkmark" : "gearshape", accessibilityDescription: nil)
    settings.toolTip = editing ? "Close Settings" : "Settings (⌘,)"
    settings.setAccessibilityLabel(settings.title)
    retry.isHidden = !dashboard.canRetry
    cancel.isHidden = dashboard.connecting == nil
    message.stringValue =
      dashboard.problem ?? dashboard.connecting.map { "Connecting to " + $0 + "…" } ?? ""
    message.toolTip = message.stringValue
    message.textColor = dashboard.problem == nil ? .secondaryLabelColor : .systemOrange
    retry.toolTip = message.stringValue + " Retry"
    cancel.toolTip = "Cancel connection"
    needsLayout = true
  }

  func display(_ board: NativeBoard?) {
    displayedBoard = board
    needsLayout = true
  }

  override func layout() {
    super.layout()
    guard let dashboard else { return }
    let width = bounds.width
    var right = width - 10
    func place(_ button: NSButton, _ size: CGFloat, _ minimum: CGFloat) {
      guard !button.isHidden else { return }
      let compact = width < minimum
      let length = compact ? 34 : size
      let position: NSControl.ImagePosition = compact ? .imageOnly : .imageLeading
      if button.imagePosition != position { button.imagePosition = position }
      right -= length
      button.frame = NSRect(x: right, y: 7, width: length, height: 32)
      right -= 4
    }
    let inline = width >= 930 && message.stringValue.isEmpty && !dashboard.settingsVisible
    place(settings, settings.title == "Done" ? 82 : 100, inline ? .infinity : 440)
    place(retry, 80, 650)
    place(cancel, 94, 650)
    let available = right - 90
    let limit = inline ? 175 : message.stringValue.isEmpty ? 280 : 176
    let length = min(max(124, machine.intrinsicContentSize.width + 12), CGFloat(limit), available)
    machine.frame = NSRect(x: 80, y: 7, width: length, height: 32)
    message.frame = NSRect(x: length + 90, y: 14, width: max(0, available - length), height: 18)
    message.isHidden = message.stringValue.isEmpty

    // In a narrow window or while connecting, the dashboard provides its own row.
    // Mount a single set of shortcuts for the active host.
    let board = inline ? displayedBoard : nil
    if navigation?.rootView.board !== board {
      navigation?.rootView.board.navigationInTitleBar = false
      navigation?.removeFromSuperview()
      navigation = nil
      if let board {
        let host = NSHostingView(rootView: BoardNavigation(board: board, windowWidth: width))
        // This is the title bar itself. Applying NSWindow’s title inset a second
        // time clips the lower half of the controls in a full-size content view.
        host.safeAreaRegions = []
        host.sizingOptions = []
        addSubview(host)
        navigation = host
        board.navigationInTitleBar = true
      }
    }
    if let navigation {
      if navigation.rootView.windowWidth != width { navigation.rootView.windowWidth = width }
      let start = max(machine.frame.maxX + 8, floor((width - 365) / 2))
      navigation.frame = NSRect(x: start, y: 0, width: right - start, height: bounds.height)
    }
  }
}

struct DashboardStatus: View {
  let failed: Bool
  let dashboard: Dashboard

  var body: some View {
    VStack(spacing: 16) {
      if failed {
        Image(systemName: "macwindow.badge.exclamationmark").font(.largeTitle)
        Text("Dashboard unavailable").font(.title2.bold())
        Text(
          "Quit other copies of Logios, then try again. If this keeps happening, reopen Logios from Applications or copy it again from the installer. You can still change Mac settings."
        )
        .foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 350)
        HStack {
          Button("Try Again") { dashboard.start() }.buttonStyle(.borderedProminent)
        }
      } else {
        ProgressView().controlSize(.small)
        Text("Opening Logios…").foregroundStyle(.secondary)
      }
    }.padding().frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
