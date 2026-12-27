import AppKit
import SwiftUI

// Only AppKit owns this strip. It remains usable while either document loads.
final class DashboardBar: NSView {
  private weak var dashboard: Dashboard?
  private let machine = NSPopUpButton(frame: .zero, pullsDown: true)
  private let settings = NSButton()
  private let shortcuts = NSButton()
  private let stats = NSButton()
  private let retry = NSButton()
  private let message = NSTextField(labelWithString: "")
  private let cancel = NSButton()

  init(_ dashboard: Dashboard, frame: NSRect) {
    self.dashboard = dashboard
    super.init(frame: frame)
    autoresizingMask = [.width, .minYMargin]
    wantsLayer = true
    layer?.backgroundColor = NSColor(white: 0.065, alpha: 1).cgColor
    machine.bezelStyle = .accessoryBarAction
    machine.font = .systemFont(ofSize: 13, weight: .medium)
    machine.cell?.lineBreakMode = .byTruncatingMiddle
    machine.setAccessibilityLabel("Switch dashboard")
    addSubview(machine)
    message.textColor = .secondaryLabelColor
    message.lineBreakMode = .byTruncatingTail
    addSubview(message)
    for (button, label, icon, action) in [
      (settings, "Mac Settings", "gearshape", #selector(openSettings)),
      (shortcuts, "Shortcuts", "keyboard", #selector(openKeys)),
      (stats, "Share Mac stats", "chart.bar", #selector(Dashboard.toggleStats(_:))),
      (retry, "Retry", "arrow.clockwise", #selector(Dashboard.retry)),
      (cancel, "Cancel", "xmark", #selector(Dashboard.disconnectStack)),
    ] {
      button.title = label
      button.bezelStyle = .push
      button.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
      button.imagePosition = .imageLeading
      button.target = (button == settings || button == shortcuts) ? self : dashboard
      button.action = action
      button.toolTip = label
      button.setAccessibilityLabel(label)
      addSubview(button)
    }
    settings.toolTip = "Mac Settings (⌘,)"
    update()
  }

  required init?(coder: NSCoder) { nil }

  @objc private func openSettings() { dashboard?.hub?.settings() }
  @objc private func openKeys() { dashboard?.hub?.shortcuts() }
  @objc private func machines() { dashboard?.hub?.machines() }
  @objc private func local() { dashboard?.selectStack(false) }
  @objc private func server() { dashboard?.selectStack(true) }
  @objc private func disconnect() { dashboard?.disconnectStack() }

  func resetStats() {
    stats.contentTintColor = nil
    stats.title = "Share Mac stats"
    stats.toolTip = stats.title
    stats.setAccessibilityLabel(stats.title)
    stats.isEnabled = true
  }

  func update() {
    guard let dashboard else { return }
    let viewing = dashboard.remoteVisible
    let name = viewing ? dashboard.stackName : "This Mac"
    let hasStack = dashboard.stackView != nil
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
    stats.isHidden = !hasStack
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

  override func layout() {
    super.layout()
    let width = bounds.width
    var right = width - 10
    func place(_ button: NSButton, _ size: CGFloat, _ minimum: CGFloat) {
      guard !button.isHidden else { return }
      let compact = width < minimum
      let length = compact ? 34 : size
      button.imagePosition = compact ? .imageOnly : .imageLeading
      right -= length
      button.frame = NSRect(x: right, y: 7, width: length, height: 32)
      right -= 4
    }
    place(settings, 130, 590)
    place(shortcuts, 110, 715)
    place(stats, 148, 755)
    place(retry, 80, 650)
    place(cancel, 94, 650)
    let available = right - 90
    let limit = message.stringValue.isEmpty ? 280 : 176
    let length = min(max(124, machine.intrinsicContentSize.width + 12), CGFloat(limit), available)
    machine.frame = NSRect(x: 80, y: 7, width: length, height: 32)
    message.frame = NSRect(x: length + 90, y: 14, width: max(0, available - length), height: 18)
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
          Button("Mac Settings…") { dashboard.hub?.settings() }
          Button("Try Again") { dashboard.start() }.buttonStyle(.borderedProminent)
        }
      } else {
        ProgressView().controlSize(.small)
        Text("Opening Logios…").foregroundStyle(.secondary)
      }
    }.padding().frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
