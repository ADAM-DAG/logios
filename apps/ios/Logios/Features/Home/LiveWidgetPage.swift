import SwiftUI
import UIKit
import WebKit

/// A widget's live page from the board, playing the app's motion. Shown over
/// the widget's cached picture, which stays until the page has finished
/// loading; `onLoad` says whether it did.
///
/// Locked down: one page and nothing it links to, no stored data, no script
/// bridge, no touches (the tile's own gestures handle those), no scrolling.
struct LiveWidgetPage: UIViewRepresentable {
    var url: URL
    var onLoad: (Bool) -> Void

    /// Every tile shares one store, kept in memory only. WebKit already shares
    /// one web content process between web views since iOS 15, so no process pool.
    @MainActor private static let dataStore = WKWebsiteDataStore.nonPersistent()

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Self.dataStore
        config.suppressesIncrementalRendering = true
        config.dataDetectorTypes = []
        config.allowsInlineMediaPlayback = false
        config.mediaTypesRequiringUserActionForPlayback = .all
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.preferences.isElementFullscreenEnabled = false

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.underPageBackgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isUserInteractionEnabled = false
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.navigationDelegate = context.coordinator
        context.coordinator.onLoad = onLoad
        context.coordinator.load(url, in: web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.onLoad = onLoad
        if context.coordinator.url != url { context.coordinator.load(url, in: web) }
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        coordinator.stop()
        web.stopLoading()
        web.navigationDelegate = nil
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        private(set) var url: URL?
        var onLoad: ((Bool) -> Void)?
        private var current: WKNavigation?
        private var fellBack = false
        private var fetch: Task<Void, Never>?

        func load(_ url: URL, in web: WKWebView) {
            stop()
            self.url = url
            fellBack = false
            var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
            Pairing.authorize(&req)
            req.setValue("text/html", forHTTPHeaderField: "Accept")
            current = web.load(req)
        }

        func stop() {
            fetch?.cancel()
            fetch = nil
            current = nil
        }

        /// The page itself, in the main frame; nothing it links to, no frames.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url, action.targetFrame?.isMainFrame == true, action.request.url == url else { return .cancel }
            return .allow
        }

        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
            if let http = response.response as? HTTPURLResponse, http.statusCode != 200 { return .cancel }
            return .allow
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard navigation === current else { return }
            onLoad?(true)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            guard navigation === current else { return }
            fallBack(webView)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            guard navigation === current else { return }
            fallBack(webView)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            onLoad?(false)
            if let url { load(url, in: webView) }
        }

        /// The web view couldn't load it itself: fetch the page with the app's
        /// own networking and hand it over, else stay on the picture.
        private func fallBack(_ web: WKWebView) {
            guard !fellBack, let url else { onLoad?(false); return }
            fellBack = true
            fetch = Task { [weak self, weak web] in
                let html = await API.widgetPage(url)
                guard let self, !Task.isCancelled, self.url == url else { return }
                guard let html, let web else { self.onLoad?(false); return }
                self.current = web.loadHTMLString(html, baseURL: url)
            }
        }
    }
}
