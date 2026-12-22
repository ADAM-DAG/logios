#if DEBUG
import SwiftUI
import WidgetKit

/// Debug only (logios://widgets): the widget's views at their real sizes,
/// fed by the cached snapshot, so they can be checked without a Home Screen.
struct WidgetGallery: View {
    var body: some View {
        let entry = Shared.cachedSnapshot().map { StatusEntry($0, stale: false) } ?? .placeholder
        ScrollView {
            VStack(spacing: 24) {
                HStack(spacing: 20) {
                    tile(entry, .systemSmall, 170, 170)
                    VStack(spacing: 14) {
                        tile(entry, .accessoryRectangular, 172, 76, accessory: true)
                        tile(entry, .accessoryCircular, 76, 76, accessory: true)
                    }
                }
                tile(entry, .systemMedium, 364, 170)
            }
            .padding(.vertical, 40)
            .frame(maxWidth: .infinity)
        }
        .background(Color(white: 0.16))
    }

    private func tile(_ e: StatusEntry, _ f: WidgetFamily, _ w: CGFloat, _ h: CGFloat, accessory: Bool = false) -> some View {
        StatusWidgetView(entry: e, family: f)
            .padding(accessory ? 0 : 16)
            .frame(width: w, height: h)
            .background(accessory ? Color.clear : Color.black, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .foregroundStyle(.white)
    }
}
#endif
