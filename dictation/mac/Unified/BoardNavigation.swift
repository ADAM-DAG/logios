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

private struct TabBounds<Item: Hashable>: PreferenceKey {
  static var defaultValue: [Item: Anchor<CGRect>] { [:] }
  static func reduce(
    value: inout [Item: Anchor<CGRect>], nextValue: () -> [Item: Anchor<CGRect>]
  ) {
    value.merge(nextValue()) { _, new in new }
  }
}

extension View {
  func selectionTab<Item: Hashable>(_ item: Item, active: Bool) -> some View {
    accessibilityAddTraits(active ? .isSelected : [])
      .anchorPreference(key: TabBounds<Item>.self, value: .bounds) { [item: $0] }
  }

  func slidingSelection<Item: Hashable>(_ current: Item) -> some View {
    modifier(SlidingSelection(current: current))
  }
}

private struct SlidingSelection<Item: Hashable>: ViewModifier {
  let current: Item
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast

  func body(content: Content) -> some View {
    content.backgroundPreferenceValue(TabBounds<Item>.self) { bounds in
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

struct BoardNavigation: View {
  let board: NativeBoard
  var windowWidth: CGFloat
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
      .slidingSelection(current)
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
    .selectionTab(item, active: selected)
  }
}

struct BoardSearch<Accessory: View>: View {
  let title: String
  @Binding var query: String
  @Binding var focusRequested: Bool
  let clear: () -> Void
  let accessory: () -> Accessory
  @FocusState private var searching: Bool

  init(
    _ title: String, text: Binding<String>, focus: Binding<Bool> = .constant(false),
    onClear: @escaping () -> Void = {},
    @ViewBuilder accessory: @escaping () -> Accessory = { EmptyView() }
  ) {
    self.title = title
    _query = text
    _focusRequested = focus
    clear = onClear
    self.accessory = accessory
  }

  var body: some View {
    HStack(spacing: 7) {
      Button("Find", systemImage: "magnifyingglass") { searching = true }
        .keyboardShortcut("f").labelStyle(.iconOnly).buttonStyle(.plain)
        .foregroundStyle(.secondary).help("Find  ⌘F")
      TextField(title, text: $query).focused($searching).textFieldStyle(.plain)
      if !query.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") {
          query = ""
          searching = true
          clear()
        }.buttonStyle(.plain).labelStyle(.iconOnly).foregroundStyle(.secondary)
      }
      accessory()
    }.padding(.leading, 12).padding(.trailing, Accessory.self == EmptyView.self ? 12 : 5)
      .frame(height: 34)
      .background(.white.opacity(0.075), in: Capsule())
      .overlay {
        Capsule().strokeBorder(.white.opacity(searching ? 0.35 : 0.045)).allowsHitTesting(false)
      }
      .onChange(of: focusRequested, initial: true) {
        if focusRequested {
          searching = true
          focusRequested = false
        }
      }
  }
}
