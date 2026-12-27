import SwiftUI
import WebKit

/// A designed mail (sections, colours, images) shown as it was sent, the way
/// Mail does: as wide as the screen, scaled down when the design is wider, and
/// as tall as its content so the reader scrolls as one page. Nothing the mail
/// carries runs as script; links open outside the app.
struct MailHTMLView: View {
    var html: String
    @State private var height: CGFloat = 0

    var body: some View {
        MailWeb(html: html, height: $height)
            .frame(height: max(height, 1))
            .opacity(height > 1 ? 1 : 0)
            .overlay(alignment: .top) {
                if height <= 1 { BodySkeleton().padding(.horizontal, 16) }
            }
            .animation(Motion.smooth, value: height > 1)
            .accessibilityElement(children: .contain)
    }
}

private struct MailWeb: UIViewRepresentable {
    var html: String
    @Binding var height: CGFloat

    func makeCoordinator() -> Coordinator { Coordinator(height: $height) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.dataDetectorTypes = [.link]
        config.userContentController.addUserScript(
            WKUserScript(source: Self.fit, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))

        let web = WKWebView(frame: .zero, configuration: config)
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        context.coordinator.watch(web)
        context.coordinator.loaded = html
        web.loadHTMLString(Self.page(html), baseURL: nil)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        guard context.coordinator.loaded != html else { return }
        context.coordinator.loaded = html
        web.loadHTMLString(Self.page(html), baseURL: nil)
    }

    /// The mail on a white sheet, light only: designs assume white paper, and
    /// darkening someone else's colours is how text ends up black on black.
    static func page(_ body: String) -> String {
        """
        <!doctype html><html><head><meta charset="utf-8">
        \(ConnectionPolicy.contentPolicy)
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="color-scheme" content="light only">
        <style>
        html { -webkit-text-size-adjust: 100%; background: #fff; }
        body { margin: 0; padding: 12px; background: #fff; color: #000;
               font: 15px -apple-system, Helvetica, sans-serif; overflow-wrap: break-word; }
        img { max-width: 100%; height: auto; }
        </style></head><body>\(body)</body></html>
        """
    }

    /// Runs in the app's own script world, so it works with the mail's scripts off.
    /// A design wider than the screen gets a viewport that wide, and WebKit scales it to fit.
    /// The margin takes the colour of the design's outer background, so a dark
    /// newsletter isn't framed in white.
    static let fit = """
    (function () {
      function paper() {
        var b = document.body, el = b, bg = null;
        for (var i = 0; i < 10 && el && !bg; i++) {
          var next = null;
          for (var k = el.firstElementChild; k; k = k.nextElementSibling) {
            if (k.offsetWidth >= b.clientWidth * 0.9 && k.offsetHeight > 0) { next = k; break; }
          }
          el = next;
          if (!el) break;
          var c = getComputedStyle(el).backgroundColor;
          if (c && c !== 'transparent' && !/rgba\\(.*, 0\\)$/.test(c)) bg = c;
        }
        if (bg) { document.documentElement.style.background = bg; b.style.background = bg; }
      }
      function fit() {
        var d = document.documentElement, b = document.body;
        if (!b) return;
        var w = Math.max(b.scrollWidth, d.scrollWidth);
        if (w > window.innerWidth + 1) {
          var m = document.querySelector('meta[name=viewport]');
          if (m) m.setAttribute('content', 'width=' + w);
        }
      }
      fit();
      paper();
      window.addEventListener('load', function () { fit(); paper(); });
    })();
    """

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        var height: Binding<CGFloat>
        var loaded = ""
        private var size: NSKeyValueObservation?

        init(height: Binding<CGFloat>) { self.height = height }

        /// The page's height comes from the scroll view: it is the laid-out,
        /// scaled size, and it grows as images arrive.
        func watch(_ web: WKWebView) {
            size = web.scrollView.observe(\.contentSize, options: [.new]) { [weak self] _, change in
                guard let h = change.newValue?.height else { return }
                MainActor.assumeIsolated {
                    guard let self, h > 1, abs(h - self.height.wrappedValue) > 0.5 else { return }
                    self.height.wrappedValue = h.rounded(.up)
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            if action.navigationType == .linkActivated, ConnectionPolicy.externalLink(url) {
                Haptics.tap()
                await UIApplication.shared.open(url)
                return .cancel
            }
            return action.targetFrame?.isMainFrame == true && url.absoluteString == "about:blank" ? .allow : .cancel
        }
    }
}
