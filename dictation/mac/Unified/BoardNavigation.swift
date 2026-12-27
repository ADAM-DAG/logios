import SwiftUI

// Button labels keep the same metrics while the selection moves behind them.
struct ToolButtonStyle: ButtonStyle {
  var inset: CGFloat = 0
  var active = false
  @Environment(\.isEnabled) private var enabled
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    let emphasized = active || hovering || configuration.isPressed
    configuration.label
      .padding(.horizontal, inset)
      .frame(minWidth: 30, minHeight: 30)
      .foregroundStyle(.white.opacity(enabled ? (emphasized ? 0.96 : 0.69) : 0.32))
      .background(
        .white.opacity(configuration.isPressed ? 0.12 : hovering && enabled && !active ? 0.075 : 0),
        in: Capsule()
      )
      .contentShape(Capsule())
      .onHover { hovering = $0 }
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.96 : 1)
      .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: hovering)
      .animation(reduceMotion ? nil : .snappy(duration: 0.16), value: configuration.isPressed)
  }
}

private enum NavigationItem: Hashable {
  case page(BoardPage)
  case ask
}

private struct TabBounds: PreferenceKey {
  static let defaultValue: [NavigationItem: Anchor<CGRect>] = [:]
  static func reduce(
    value: inout [NavigationItem: Anchor<CGRect>], nextValue: () -> [NavigationItem: Anchor<CGRect>]
  ) {
    value.merge(nextValue()) { _, new in new }
  }
}

struct BoardNavigation: View {
  let board: NativeBoard
  var windowWidth: CGFloat
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast
  private var compact: Bool { windowWidth < 630 }
  private var split: Bool { board.canSplitAsk(width: windowWidth) }
  private var current: NavigationItem {
    board.asking && !split ? .ask : .page(board.page)
  }

  var body: some View {
    if !board.signedOut && !board.setupVisible {
      HStack(spacing: compact ? 2 : 4) {
        ForEach(Array(BoardPage.allCases.enumerated()), id: \.element) { index, page in
          tab(
            page.rawValue, symbol: page.symbol, item: .page(page), selected: current == .page(page)
          ) {
            board.go(page)
          }
          .keyboardShortcut(KeyEquivalent(Character(String(index + 1))))
          .help("\(page.rawValue)  ⌘\(index + 1)")
        }
        Spacer(minLength: 4)
        Button("Commands", systemImage: "magnifyingglass") { board.palette = true }
          .keyboardShortcut("k").labelStyle(.iconOnly).buttonStyle(ToolButtonStyle())
          .help("Commands  ⌘K")
        Button {
          Task { await board.refresh(fresh: true) }
        } label: {
          if board.loading {
            ProgressView().controlSize(.small)
          } else {
            Image(systemName: "arrow.clockwise")
          }
        }
        .buttonStyle(ToolButtonStyle()).accessibilityLabel("Refresh")
        .keyboardShortcut("r").help("Refresh  ⌘R").disabled(board.loading)
        tab("Ask", symbol: "bubble.left", item: .ask, selected: board.asking) {
          if board.asking { board.asking = false } else { board.ask() }
        }
        .background(.white.opacity(board.asking && split ? 0.105 : 0), in: Capsule())
        .keyboardShortcut("j").help("Ask  ⌘J")
      }
      .font(.system(size: 13, weight: .medium))
      .backgroundPreferenceValue(TabBounds.self) { bounds in
        GeometryReader { proxy in
          if let anchor = bounds[current] {
            let frame = proxy[anchor]
            Capsule().fill(.white.opacity(contrast == .increased ? 0.25 : 0.13))
              .overlay { Capsule().strokeBorder(.white.opacity(0.055)) }
              .frame(width: frame.width, height: frame.height)
              .offset(x: frame.minX, y: frame.minY)
              .animation(
                reduceMotion ? nil : .snappy(duration: 0.28, extraBounce: 0), value: current
              )
              .accessibilityHidden(true)
          }
        }.allowsHitTesting(false)
      }
    }
  }

  private func tab(
    _ title: String, symbol: String, item: NavigationItem, selected: Bool,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: 6) {
        Image(systemName: symbol)
        if !compact || item == .ask { Text(title).lineLimit(1) }
      }.fixedSize()
    }
    .buttonStyle(ToolButtonStyle(inset: compact ? 9 : 12, active: selected))
    .accessibilityLabel(title)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .anchorPreference(key: TabBounds.self, value: .bounds) { [item: $0] }
  }
}
