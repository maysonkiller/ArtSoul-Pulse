import Foundation
import WebKit

/// Serve bundle resources in this WKWebView only. No listener or app URL registration.
final class Assets: NSObject, WKURLSchemeHandler {
    static let scheme = "pulse-local"
    static let entry = URL(string: "pulse-local://localhost/index.html")!
    private static let types = [
        "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
        "css": "text/css", "svg": "image/svg+xml", "png": "image/png",
        "webp": "image/webp", "woff2": "font/woff2", "ico": "image/x-icon",
        "webmanifest": "application/manifest+json", "json": "application/json"
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET", let url = task.request.url,
              url.scheme == Self.scheme, url.host == "localhost",
              url.user == nil, url.password == nil, url.port == nil,
              let type = Self.types[url.pathExtension.lowercased()],
              let bundle = Bundle.main.resourceURL
        else { task.didFailWithError(URLError(.unsupportedURL)); return }

        // The entire UI is a single folder reference copied by XcodeGen.
        // Never treat a request path as an absolute local filesystem path.
        let root = bundle.appendingPathComponent("www", isDirectory: true).resolvingSymlinksInPath()
        let name = url.lastPathComponent
        let file = root.appendingPathComponent(name, isDirectory: false).resolvingSymlinksInPath()
        guard url.path == "/" + name, file.deletingLastPathComponent().path == root.path,
              let data = try? Data(contentsOf: file),
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: [
                "Content-Type": type + (type.hasPrefix("text/") ? "; charset=utf-8" : ""),
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; manifest-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; frame-ancestors 'none'"
              ])
        else { task.didFailWithError(URLError(.fileDoesNotExist)); return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    // All reads above finish synchronously before control returns to WebKit.
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
