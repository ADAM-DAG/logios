import SwiftUI
import UIKit

/// One action under a peek, as a system menu item.
struct PeekAction {
    var title: String
    var icon: String
    var destructive = false
    var handler: () -> Void
}

/// How a peekable view answers a finger: rows fill like a list cell, cards
/// shrink a little like a tile.
enum PeekPress: Equatable {
    case row(EdgeInsets = EdgeInsets())
    case card

    static var row: PeekPress { .row() }
}

extension View {
    /// Tap runs `open`. Press and hold lifts the view and grows a preview out of
    /// it with actions below, the way Mail, Messages and WhatsApp do; tapping the
    /// preview runs `open` too.
    ///
    /// Built on UIKit (a control with a context-menu interaction) because
    /// SwiftUI's menu can't open the item from its preview, and a UIKit view on
    /// top of SwiftUI buttons keeps their taps from arriving. So the control
    /// takes the tap itself; the SwiftUI button underneath stays for VoiceOver.
    ///
    /// Previews are hosted outside this view's environment: hand them data, or
    /// the store itself, never `@Environment`.
    func peek<P: View>(
        radius: CGFloat = 0,
        press: PeekPress = .row,
        open: (() -> Void)? = nil,
        actions: @escaping () -> [PeekAction] = { [] },
        @ViewBuilder preview: @escaping () -> P
    ) -> some View {
        modifier(PeekModifier(radius: radius, press: press, open: open, actions: actions, preview: { AnyView(preview()) }))
    }
}

private struct PeekModifier: ViewModifier {
    var radius: CGFloat
    var press: PeekPress
    var open: (() -> Void)?
    var actions: () -> [PeekAction]
    var preview: () -> AnyView
    @State private var pressed = false

    func body(content: Content) -> some View {
        content
            .background {
                if case .row(let insets) = press, pressed {
                    Palette.cardPressed.padding(EdgeInsets(top: -insets.top, leading: -insets.leading, bottom: -insets.bottom, trailing: -insets.trailing))
                }
            }
            .scaleEffect(press == .card && pressed ? 0.97 : 1)
            .animation(pressed ? .easeOut(duration: 0.1) : Motion.snappy, value: pressed)
            .overlay(PeekHost(radius: radius, open: open, actions: actions, preview: preview, pressed: $pressed))
    }
}

/// A touch target that reports when it's held down.
private final class PeekControl: UIControl {
    var onHighlight: ((Bool) -> Void)?
    override var isHighlighted: Bool {
        didSet { if oldValue != isHighlighted { onHighlight?(isHighlighted) } }
    }
}

private struct PeekHost: UIViewRepresentable {
    var radius: CGFloat
    var open: (() -> Void)?
    var actions: () -> [PeekAction]
    var preview: () -> AnyView
    @Binding var pressed: Bool

    func makeCoordinator() -> Coordinator { Coordinator(host: self) }

    func makeUIView(context: Context) -> PeekControl {
        let control = PeekControl()
        control.backgroundColor = .clear
        control.isAccessibilityElement = false
        control.accessibilityElementsHidden = true
        control.addTarget(context.coordinator, action: #selector(Coordinator.tapped), for: .touchUpInside)
        control.addInteraction(UIContextMenuInteraction(delegate: context.coordinator))
        let coordinator = context.coordinator
        control.onHighlight = { on in
            if on { Haptics.press() }
            coordinator.host.pressed = on
        }
        return control
    }

    func updateUIView(_ control: PeekControl, context: Context) {
        context.coordinator.host = self
    }

    @MainActor
    final class Coordinator: NSObject, UIContextMenuInteractionDelegate {
        var host: PeekHost
        /// A picture of the row taken as the press starts, so the row itself
        /// lifts (the host view on top of it draws nothing).
        private var lifted: UIView?

        init(host: PeekHost) { self.host = host }

        @objc func tapped() {
            host.open?()
        }

        func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
            let host = host
            host.pressed = false
            // Ask for a width that fits the screen with the system's margins, measure
            // the height at that width, and keep the content flexible so it wraps to
            // whatever width the system finally gives the preview.
            let width = min(360, (interaction.view?.window?.bounds.width ?? 390) - 48)
            return UIContextMenuConfiguration(identifier: nil, previewProvider: {
                // The preview reports its height as it changes (a conversation
                // arriving), and the menu resizes to it.
                let box = ControllerBox()
                let root = host.preview()
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height in
                        box.controller?.preferredContentSize = CGSize(width: width, height: min(640, ceil(height)))
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                let controller = UIHostingController(rootView: AnyView(root))
                box.controller = controller
                controller.overrideUserInterfaceStyle = .dark
                controller.view.backgroundColor = UIColor(Palette.card)
                let size = controller.sizeThatFits(in: CGSize(width: width, height: 640))
                controller.preferredContentSize = CGSize(width: width, height: min(640, size.height))
                return controller
            }, actionProvider: { _ in
                UIMenu(children: host.actions().map { a in
                    UIAction(title: a.title, image: UIImage(systemName: a.icon), attributes: a.destructive ? .destructive : []) { _ in
                        a.handler()
                    }
                })
            })
        }

        func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration, highlightPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? {
            targeted(interaction, fresh: true)
        }

        func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration, dismissalPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? {
            targeted(interaction, fresh: false)
        }

        func contextMenuInteraction(_ interaction: UIContextMenuInteraction, willPerformPreviewActionForMenuWith configuration: UIContextMenuConfiguration, animator: any UIContextMenuInteractionCommitAnimating) {
            guard let open = host.open else { return }
            // Open as the preview fades, not after it has shrunk back into the row.
            animator.preferredCommitStyle = .pop
            animator.addAnimations { open() }
        }

        private func targeted(_ interaction: UIContextMenuInteraction, fresh: Bool) -> UITargetedPreview? {
            guard let view = interaction.view, let window = view.window, view.bounds.width > 0 else { return nil }
            if fresh || lifted == nil {
                let frame = view.convert(view.bounds, to: window)
                lifted = window.resizableSnapshotView(from: frame, afterScreenUpdates: false, withCapInsets: .zero)
            }
            guard let lifted else { return nil }
            lifted.frame = CGRect(origin: .zero, size: view.bounds.size)
            let parameters = UIPreviewParameters()
            parameters.visiblePath = UIBezierPath(roundedRect: view.bounds, cornerRadius: host.radius)
            parameters.backgroundColor = .clear
            let target = UIPreviewTarget(container: view, center: CGPoint(x: view.bounds.midX, y: view.bounds.midY))
            return UITargetedPreview(view: lifted, parameters: parameters, target: target)
        }
    }
}

/// Lets the preview's own view reach the controller hosting it.
@MainActor
private final class ControllerBox {
    weak var controller: UIViewController?
}
