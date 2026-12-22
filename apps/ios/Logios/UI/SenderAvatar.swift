import SwiftUI
import UIKit

/// Company logos for mail senders, fetched through the board (which finds and
/// caches them), so the phone talks to nobody else. Kept for the session;
/// URLCache keeps them across launches for a week.
@MainActor @Observable
final class Logos {
    static let shared = Logos()

    private(set) var images: [String: Logo] = [:]
    @ObservationIgnored private var tried: Set<String> = []

    struct Logo {
        var image: UIImage
        /// Transparent corners: a glyph that needs a white tile and some air around it.
        var glyph: Bool
    }

    /// The part after the @, which the board narrows to the company's own domain.
    static func domain(_ address: String) -> String? {
        guard let at = address.lastIndex(of: "@") else { return nil }
        let d = address[address.index(after: at)...].lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        return d.contains(".") ? d : nil
    }

    func load(_ domain: String) async {
        guard !tried.contains(domain) else { return }
        tried.insert(domain)
        var req = URLRequest(url: Shared.server.appending(path: "api/logo/\(domain)"))
        Pairing.authorize(&req)
        req.timeoutInterval = 30
        guard let (data, res) = try? await URLSession.shared.data(for: req),
              (res as? HTTPURLResponse)?.statusCode == 200,
              let image = UIImage(data: data) else { return }
        images[domain] = Logo(image: image, glyph: Self.clearCorner(image))
    }

    private static func clearCorner(_ image: UIImage) -> Bool {
        guard let cg = image.cgImage else { return false }
        var px = [UInt8](repeating: 0, count: 4)
        let drawn: Bool = px.withUnsafeMutableBytes { buf in
            guard let ctx = CGContext(data: buf.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            // Only the top-left source pixel lands in the 1×1 context.
            ctx.draw(cg, in: CGRect(x: 0, y: 1 - CGFloat(cg.height), width: CGFloat(cg.width), height: CGFloat(cg.height)))
            return true
        }
        return drawn && px[3] < 200
    }
}

/// Who a mail is from, the way Mail shows it: the company's logo when it has
/// one, otherwise initials. Brands sit in a rounded square, people in a circle.
struct SenderAvatar: View {
    var name: String
    /// The sender's address, when known; no address means initials.
    var address: String?
    var square = false
    var size: CGFloat = 40

    var body: some View {
        let domain = address.flatMap(Logos.domain)
        let logo = domain.flatMap { Logos.shared.images[$0] }
        ZStack {
            if let logo {
                let shape = RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                Image(uiImage: logo.image)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: logo.glyph ? .fit : .fill)
                    .padding(logo.glyph ? size * 0.16 : 0)
                    .frame(width: size, height: size)
                    .background(.white)
                    .clipShape(shape)
                    .overlay(shape.strokeBorder(Palette.line, lineWidth: 0.5))
                    .transition(.opacity)
            } else {
                Avatar(name: name, square: square, size: size)
                    .transition(.opacity)
            }
        }
        .frame(width: size, height: size)
        .animation(.easeOut(duration: 0.2), value: logo != nil)
        .task(id: domain) {
            if let domain { await Logos.shared.load(domain) }
        }
        .accessibilityHidden(true)
    }
}
