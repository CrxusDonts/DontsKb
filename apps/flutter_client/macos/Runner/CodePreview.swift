import FlutterMacOS
import Foundation
import JavaScriptCore
import WebKit

final class CodePreview {
  private let queue = DispatchQueue(label: "dontskb.code-preview", qos: .userInitiated)
  private lazy var highlight: JSValue? = {
    let asset = FlutterDartProject.lookupKey(forAsset: "assets/editor/syntax.js")
    let url = Bundle.main.bundleURL.appendingPathComponent(asset)
    guard let script = try? String(contentsOf: url, encoding: .utf8),
          let context = JSContext() else { return nil }
    context.evaluateScript(script, withSourceURL: url)
    guard context.exception == nil else { return nil }
    return context.objectForKeyedSubscript("dontskbCodeSyntax")?
      .objectForKeyedSubscript("highlightPreview")
  }()

  func register(messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "dontskb/code-preview", binaryMessenger: messenger)
      .setMethodCallHandler { call, result in
        guard call.method == "highlight" else {
          result(FlutterMethodNotImplemented)
          return
        }
        guard let args = call.arguments as? [String: Any],
              let fileName = args["fileName"] as? String,
              fileName.utf16.count <= 1024 else {
          result(nil)
          return
        }
        let source = args["source"] as? String
        let bounded = source.flatMap { $0.utf16.count <= 120_000 ? $0 : nil }
        let hint = args["languageHint"] as? String ?? ""
        self.queue.async {
          // Pass the artifact bytes as text data to the bundled highlighter.
          let input: Any = bounded.map { $0 as Any } ?? NSNull()
          let value = self.highlight?.call(withArguments: [input, fileName, hint])?.toDictionary()
          DispatchQueue.main.async { result(value) }
        }
      }
  }
}

final class MermaidRenderer: NSObject, WKNavigationDelegate, WKURLSchemeHandler {
  private struct Request {
    let id: Int
    let source: String
    let theme: String
    let pixelRatio: Double
    let result: FlutterResult
  }

  private static let scheme = "dontskb-mermaid"
  private static let entryURL = URL(string: "\(scheme)://renderer/mermaid-render.html")!
  private static let maxSourceChars = 50_000
  private static let maxPngBytes = 12 * 1024 * 1024
  private static let renderTimeoutSeconds: TimeInterval = 15

  private var webView: WKWebView?
  private var pageReady = false
  private var entryLoaded = false
  private var queue: [Request] = []
  private var nextId = 0
  private var activeRequest: Request?
  private var timeoutWorkItem: DispatchWorkItem?

  func register(messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "dontskb/mermaid-render", binaryMessenger: messenger)
      .setMethodCallHandler { [weak self] call, result in
        guard call.method == "render" else {
          result(FlutterMethodNotImplemented)
          return
        }
        guard let self else {
          result(FlutterError(code: "disposed", message: "Mermaid renderer unavailable.", details: nil))
          return
        }
        guard let args = call.arguments as? [String: Any],
              let source = args["source"] as? String,
              !source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              source.utf16.count <= Self.maxSourceChars
        else {
          result(FlutterError(code: "invalid_source", message: "Mermaid source is empty or too large.", details: nil))
          return
        }
        let rawTheme = args["theme"] as? String
        let theme = rawTheme == "dark" ? "dark" : "light"
        let rawDpr = (args["pixelRatio"] as? NSNumber)?.doubleValue ?? 2.0
        let pixelRatio = rawDpr.isFinite ? min(3.0, max(1.0, rawDpr)) : 2.0

        self.nextId += 1
        self.queue.append(
          Request(id: self.nextId, source: source, theme: theme, pixelRatio: pixelRatio, result: result)
        )
        self.drain()
      }
  }

  private func ensureWebView() -> WKWebView {
    if let webView { return webView }
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    config.setURLSchemeHandler(self, forURLScheme: Self.scheme)

    let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 720), configuration: config)
    view.navigationDelegate = self
    self.webView = view
    self.pageReady = false
    self.entryLoaded = false
    view.load(URLRequest(url: Self.entryURL))
    return view
  }

  private func drain() {
    guard activeRequest == nil, !queue.isEmpty else { return }
    let view = ensureWebView()
    guard pageReady else { return }

    let req = queue.removeFirst()
    activeRequest = req

    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.activeRequest?.id == req.id else { return }
      self.finishActiveError(code: "timeout", message: "Mermaid render timed out.")
    }
    timeoutWorkItem = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.renderTimeoutSeconds, execute: timeout)

    view.callAsyncJavaScript(
      "return await window.dontskbMermaidRenderPng(source, theme, pixelRatio);",
      arguments: [
        "source": req.source,
        "theme": req.theme,
        "pixelRatio": req.pixelRatio,
      ],
      in: nil,
      in: .page
    ) { [weak self] outcome in
      DispatchQueue.main.async {
        guard let self, self.activeRequest?.id == req.id else { return }
        switch outcome {
        case .failure(let error):
          self.finishActiveError(code: "render_failed", message: error.localizedDescription)
        case .success(let value):
          guard let dict = value as? [String: Any],
                let b64 = dict["pngBase64"] as? String,
                let width = (dict["width"] as? NSNumber)?.intValue,
                let height = (dict["height"] as? NSNumber)?.intValue,
                width > 0, height > 0,
                let data = Data(base64Encoded: b64),
                !data.isEmpty, data.count <= Self.maxPngBytes
          else {
            self.finishActiveError(code: "invalid_output", message: "Invalid Mermaid PNG output.")
            return
          }
          self.timeoutWorkItem?.cancel()
          self.timeoutWorkItem = nil
          self.activeRequest = nil
          req.result([
            "bytes": FlutterStandardTypedData(bytes: data),
            "width": width,
            "height": height,
          ])
          self.drain()
        }
      }
    }
  }

  private func finishActiveError(code: String, message: String) {
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    guard let current = activeRequest else { return }
    activeRequest = nil
    current.result(FlutterError(code: code, message: message, details: nil))
    drain()
  }

  private func destroyWebView() {
    pageReady = false
    entryLoaded = false
    webView?.navigationDelegate = nil
    webView?.stopLoading()
    webView = nil
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard webView === self.webView, webView.url == Self.entryURL else { return }
    pageReady = true
    drain()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    guard webView === self.webView else { return }
    destroyWebView()
    finishActiveError(code: "load_failed", message: error.localizedDescription)
  }

  func webView(
    _ webView: WKWebView,
    didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    guard webView === self.webView else { return }
    destroyWebView()
    finishActiveError(code: "load_failed", message: error.localizedDescription)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    guard webView === self.webView else { return }
    destroyWebView()
    finishActiveError(code: "render_process_gone", message: "Mermaid WebView terminated.")
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let isEntry = !entryLoaded
      && action.targetFrame?.isMainFrame == true
      && action.request.url == Self.entryURL
    if isEntry { entryLoaded = true }
    decisionHandler(isEntry ? .allow : .cancel)
  }

  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    guard let url = urlSchemeTask.request.url,
          url.scheme == Self.scheme,
          url.host == "renderer"
    else {
      urlSchemeTask.didFailWithError(NSError(domain: "DontsKbMermaid", code: 403))
      return
    }
    let assetName: String
    let mimeType: String
    switch url.path {
    case "/mermaid-render.html":
      assetName = "assets/editor/mermaid-render.html"
      mimeType = "text/html"
    case "/mermaid.js":
      assetName = "assets/editor/mermaid.js"
      mimeType = "application/javascript"
    default:
      urlSchemeTask.didFailWithError(NSError(domain: "DontsKbMermaid", code: 404))
      return
    }
    let key = FlutterDartProject.lookupKey(forAsset: assetName)
    let fileUrl = Bundle.main.bundleURL.appendingPathComponent(key)
    guard let data = try? Data(contentsOf: fileUrl) else {
      urlSchemeTask.didFailWithError(NSError(domain: "DontsKbMermaid", code: 404))
      return
    }
    let response = HTTPURLResponse(
      url: url,
      statusCode: 200,
      httpVersion: "HTTP/1.1",
      headerFields: [
        "Content-Type": "\(mimeType); charset=utf-8",
        "Content-Length": "\(data.count)",
      ]
    )!
    urlSchemeTask.didReceive(response)
    urlSchemeTask.didReceive(data)
    urlSchemeTask.didFinish()
  }

  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
