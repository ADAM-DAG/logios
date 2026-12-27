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
    let api: API
    var url: URL
    var onLoad: (Bool) -> Void

    /// Every tile shares one store, kept in memory only. WebKit already shares
    /// one web content process between web views since iOS 15, so no process pool.
    @MainActor private static let dataStore = WKWebsiteDataStore.nonPersistent()

    func makeCoordinator() -> Coordinator { Coordinator(api: api) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Self.dataStore
        config.suppressesIncrementalRendering = true
        config.dataDetectorTypes = []
        config.defaultWebpagePreferences.allowsContentJavaScript = false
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
        private let api: API

        init(api: API) { self.api = api }
        private var fetch: Task<Void, Never>?

        func load(_ url: URL, in web: WKWebView) {
            stop()
            self.url = url
            // WebKit sees a static, offline document, never credentials or a server base URL.
            fetch = Task { [weak self, weak web, api] in
                let html = await api.widgetPage(url)
                guard let self, !Task.isCancelled, self.url == url else { return }
                guard let html, let web else { self.onLoad?(false); return }
                self.current = web.loadHTMLString(ConnectionPolicy.contentPolicy + html, baseURL: nil)
            }
        }

        func stop() {
            fetch?.cancel()
            fetch = nil
            current = nil
        }

        /// The page itself, in the main frame; nothing it links to, no frames.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard action.targetFrame?.isMainFrame == true,
                  action.request.url?.absoluteString == "about:blank" else { return .cancel }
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
            onLoad?(false)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            guard navigation === current else { return }
            onLoad?(false)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            onLoad?(false)
            if let url { load(url, in: webView) }
        }
    }
}
