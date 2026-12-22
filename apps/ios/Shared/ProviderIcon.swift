import SwiftUI

/// A provider's own mark (Claude, ChatGPT, Gemini, Cursor, Copilot) in its
/// series colour, so it still matches the charts. Anything else, such as a
/// subscription added by hand, keeps the small colour square.
struct ProviderIcon: View {
    var provider: String
    var color: Color
    var size: CGFloat = 14

    static let known: Set<String> = ["claude", "chatgpt", "gemini", "cursor", "copilot"]

    var body: some View {
        Group {
            if Self.known.contains(provider) {
                Image("provider-\(provider)")
                    .resizable()
                    .renderingMode(.template)
                    .scaledToFit()
                    .foregroundStyle(color)
            } else {
                RoundedRectangle(cornerRadius: size * 0.18)
                    .fill(color)
                    .frame(width: size * 0.64, height: size * 0.64)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
