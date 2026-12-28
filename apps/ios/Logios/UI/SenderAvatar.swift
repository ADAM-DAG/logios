import SwiftUI

/// Show local initials without sending a request for each sender's domain.
struct SenderAvatar: View {
    var name: String
    var address: String?
    var square = false
    var size: CGFloat = 40

    var body: some View {
        Avatar(name: name.isEmpty ? (address ?? "") : name, square: square, size: size)
            .accessibilityHidden(true)
    }
}
