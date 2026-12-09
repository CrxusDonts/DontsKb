import AppKit
import FlutterMacOS
import WebKit

final class EditorHost: NSObject, FlutterPlatformViewFactory, EditorPlatformApi {
  private let webViews = NSMapTable<NSNumber, WKWebView>(keyOptions: .strongMemory, valueOptions: .weakMemory)
  private let containers = NSMapTable<NSNumber, EditorContainerView>(keyOptions: .strongMemory, valueOptions: .weakMemory)
  private let flutter: EditorFlutterApi
  private let entry: URL?

  init(messenger: FlutterBinaryMessenger) {
    flutter = EditorFlutterApi(binaryMessenger: messenger)
    let asset = FlutterDartProject.lookupKey(forAsset: "assets/editor/index.html")
    entry = Bundle.main.bundleURL.appendingPathComponent(asset)
    super.init()
    EditorPlatformApiSetup.setUp(binaryMessenger: messenger, api: self)
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol)? {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(withViewIdentifier viewId: Int64, arguments args: Any?) -> NSView {
    guard let entry, FileManager.default.fileExists(atPath: entry.path) else {
      return NSTextField(labelWithString: "编辑器资源缺失，请重新安装应用。")
    }

    let themeArg = (args as? [String: Any])?["theme"] as? String
    let isDark = switch themeArg {
    case "dark": true
    case "light": false
    default: NSApp.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    }

    let container = EditorContainerView(dark: isDark)
    let receiver = EditorMessageReceiver(
      entry: entry,
      receive: { [weak self] json in
        self?.flutter.receive(viewId: viewId, json: json) { _ in }
      },
      reveal: { [weak container] in
        container?.reveal()
      }
    )
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    configuration.userContentController.addUserScript(WKUserScript(
      source: "document.documentElement.dataset.theme = '\(isDark ? "dark" : "light")';",
      injectionTime: .atDocumentStart,
      forMainFrameOnly: true
    ))
    configuration.userContentController.add(receiver, name: "editor")
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.setValue(false, forKey: "drawsBackground")
    view.underPageBackgroundColor = EditorContainerView.paperColor(dark: isDark)
    view.wantsLayer = true
    view.layer?.backgroundColor = NSColor.clear.cgColor
    view.alphaValue = 0
    view.navigationDelegate = receiver
    container.attach(webView: view)
    webViews.setObject(view, forKey: NSNumber(value: viewId))
    containers.setObject(container, forKey: NSNumber(value: viewId))
    view.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
    return container
  }

  func send(viewId: Int64, json: String) throws {
    guard let view = webViews.object(forKey: NSNumber(value: viewId)) else {
      throw PigeonError(code: "editor_unavailable", message: nil, details: nil)
    }
    if json.contains("\"appearance\""),
       let data = json.data(using: .utf8),
       let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
       payload["type"] as? String == "appearance",
       let theme = payload["theme"] as? String {
      containers.object(forKey: NSNumber(value: viewId))?.updateTheme(dark: theme == "dark")
    }
    view.callAsyncJavaScript(
      "window.dontskbReceive?.(JSON.parse(payload));",
      arguments: ["payload": json],
      in: nil,
      in: .page,
      completionHandler: nil
    )
  }

  private func isTrusted(_ url: URL?) -> Bool {
    guard let entry, let url, url.isFileURL else { return false }
    return url.resolvingSymlinksInPath().standardizedFileURL
      == entry.resolvingSymlinksInPath().standardizedFileURL
  }

  func focusEditor(
    viewId: Int64, session: String, target: EditorFocusTarget,
    completion: @escaping (Result<Bool, Error>) -> Void
  ) {
    guard let view = webViews.object(forKey: NSNumber(value: viewId)),
          isTrusted(view.url),
          let window = view.window, window.makeFirstResponder(view) else {
      completion(.success(false))
      return
    }

    let command = switch target {
    case .title: "focusTitle"
    case .body: "focusBody"
    case .findReplace: "openFindReplace"
    }
    view.callAsyncJavaScript(
      "return window.dontskbReceive?.({ version: 1, type: command, session: editorSession }) === true;",
      arguments: ["command": command, "editorSession": session],
      in: nil,
      in: .page
    ) { [weak view, weak window] result in
      let accepted = (try? result.get()) as? Bool == true
      guard accepted, let view, let window, view.window === window,
            let responder = window.firstResponder as? NSView else {
        completion(.success(false))
        return
      }
      completion(.success(responder === view || responder.isDescendant(of: view)))
    }
  }

  func setTitle(
    viewId: Int64, session: String, title: String,
    completion: @escaping (Result<Bool, Error>) -> Void
  ) {
    guard let view = webViews.object(forKey: NSNumber(value: viewId)),
          isTrusted(view.url) else {
      completion(.success(false))
      return
    }

    view.callAsyncJavaScript(
      "return window.dontskbReceive?.({ version: 1, type: 'setTitle', session: editorSession, title: nextTitle }) === true;",
      arguments: ["editorSession": session, "nextTitle": title],
      in: nil,
      in: .page
    ) { result in
      completion(.success((try? result.get()) as? Bool == true))
    }
  }
}

private final class EditorContainerView: NSView {
  private weak var webView: WKWebView?
  private var revealed = false

  static func paperColor(dark: Bool) -> NSColor {
    if dark {
      return NSColor(srgbRed: 0x15 / 255.0, green: 0x15 / 255.0, blue: 0x18 / 255.0, alpha: 1.0)
    }
    return NSColor(srgbRed: 0xFB / 255.0, green: 0xFB / 255.0, blue: 0xFA / 255.0, alpha: 1.0)
  }

  init(dark: Bool) {
    super.init(frame: .zero)
    wantsLayer = true
    layer?.backgroundColor = Self.paperColor(dark: dark).cgColor
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { return nil }

  func attach(webView: WKWebView) {
    self.webView = webView
    webView.translatesAutoresizingMaskIntoConstraints = true
    webView.frame = bounds
    webView.autoresizingMask = [.width, .height]
    addSubview(webView)
  }

  func updateTheme(dark: Bool) {
    let apply = {
      let color = Self.paperColor(dark: dark)
      self.layer?.backgroundColor = color.cgColor
      self.webView?.underPageBackgroundColor = color
    }
    if Thread.isMainThread {
      apply()
    } else {
      DispatchQueue.main.async(execute: apply)
    }
  }

  func reveal() {
    let apply = {
      guard !self.revealed else { return }
      self.revealed = true
      self.webView?.alphaValue = 1
    }
    if Thread.isMainThread {
      apply()
    } else {
      DispatchQueue.main.async(execute: apply)
    }
  }
}

private final class EditorMessageReceiver: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  private let trustedEntry: URL
  private let receive: (String) -> Void
  private let reveal: () -> Void

  init(entry: URL, receive: @escaping (String) -> Void, reveal: @escaping () -> Void) {
    trustedEntry = entry.resolvingSymlinksInPath().standardizedFileURL
    self.receive = receive
    self.reveal = reveal
  }

  private func isTrusted(_ url: URL?) -> Bool {
    guard let url, url.isFileURL else { return false }
    return url.resolvingSymlinksInPath().standardizedFileURL == trustedEntry
  }

  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, isTrusted(message.frameInfo.request.url),
          let json = message.body as? String, json.utf8.count <= 9 * 1024 * 1024
    else { return }
    receive(json)
    if let data = json.data(using: .utf8),
       let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
       let type = object["type"] as? String,
       type == "opened" || type == "error" {
      reveal()
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard isTrusted(webView.url) else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [reveal] in
      reveal()
    }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    receive(#"{"version":1,"type":"error","reason":"renderer_crashed"}"#)
    reveal()
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let frame = navigationAction.targetFrame, let url = navigationAction.request.url else {
      decisionHandler(.cancel)
      return
    }
    if frame.isMainFrame {
      decisionHandler(isTrusted(url) ? .allow : .cancel)
      return
    }
    let host = trustedEntry.deletingLastPathComponent().appendingPathComponent("html-runtime-host.html")
    let allowedHost = navigationAction.sourceFrame.isMainFrame && url.isFileURL &&
      url.resolvingSymlinksInPath().standardizedFileURL.path == host.path
    let allowed = allowedHost || url.absoluteString == "about:srcdoc" || url.absoluteString == "about:blank"
    decisionHandler(allowed ? .allow : .cancel)
  }
}

/// A separate nonpersistent canvas. The remote frame cannot use the editor bridge.
final class DrawioHost: NSObject, FlutterPlatformViewFactory {
  private let events: FlutterMethodChannel

  init(messenger: FlutterBinaryMessenger) {
    events = FlutterMethodChannel(name: "dontskb/drawio-events", binaryMessenger: messenger)
    super.init()
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol)? {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(withViewIdentifier viewId: Int64, arguments args: Any?) -> NSView {
    let source = (args as? [String: Any])?["source"] as? String
    let asset = FlutterDartProject.lookupKey(forAsset: "assets/editor/drawio.html")
    let entry = Bundle.main.bundleURL.appendingPathComponent(asset)
    guard (source?.utf8.count ?? 0) <= 2 * 1024 * 1024,
          FileManager.default.fileExists(atPath: entry.path)
    else { return NSTextField(labelWithString: "图表编辑器无法打开。") }
    let receiver = DrawioReceiver(entry: entry, source: source) { [weak self] raw in
      self?.events.invokeMethod("event", arguments: ["viewId": viewId, "json": raw])
    }
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    configuration.userContentController.add(receiver, name: "drawio")
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.navigationDelegate = receiver
    view.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
    return view
  }
}

private final class DrawioReceiver: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  private let entry: URL
  private let source: String?
  private let onEvent: (String) -> Void

  init(entry: URL, source: String?, onEvent: @escaping (String) -> Void) {
    self.entry = entry.resolvingSymlinksInPath().standardizedFileURL
    self.source = source
    self.onEvent = onEvent
  }

  private func isWrapper(_ url: URL?) -> Bool {
    guard let url, url.isFileURL else { return false }
    return url.resolvingSymlinksInPath().standardizedFileURL == entry
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, isWrapper(message.frameInfo.request.url),
          let raw = message.body as? String, raw.utf8.count <= 14 * 1024 * 1024
    else { return }
    onEvent(raw)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard isWrapper(webView.url) else { return }
    webView.callAsyncJavaScript(
      "window.dontskbDrawioOpen(source);",
      arguments: ["source": source.map { $0 as Any } ?? NSNull()],
      in: nil,
      in: .page
    ) { [weak self] result in
      if case .failure = result {
        self?.onEvent(#"{"type":"error","message":"无法初始化图表编辑器。"}"#)
      }
    }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    onEvent(#"{"type":"error","message":"图表编辑器进程意外退出。"}"#)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let frame = action.targetFrame, let url = action.request.url else {
      decisionHandler(.cancel)
      return
    }
    if frame.isMainFrame {
      decisionHandler(isWrapper(url) ? .allow : .cancel)
      return
    }
    let allowed = url.scheme == "https" && url.host == "embed.diagrams.net"
      && (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
    decisionHandler(allowed ? .allow : .cancel)
  }
}

/// Displays a user-owned attachment in a separate WebKit instance with no
/// script message handlers or access to the editor's file URL or storage.
final class HtmlPreviewHost: NSObject, FlutterPlatformViewFactory {
  private let events: FlutterMethodChannel
  private let views = NSMapTable<NSNumber, WKWebView>.strongToWeakObjects()

  init(messenger: FlutterBinaryMessenger) {
    events = FlutterMethodChannel(name: "dontskb/html-preview-events", binaryMessenger: messenger)
    super.init()
    events.setMethodCallHandler { [weak self] call, result in
      guard call.method == "setAppearance" else { result(FlutterMethodNotImplemented); return }
      if let args = call.arguments as? [String: Any], let id = args["viewId"] as? Int64,
         let dark = args["dark"] as? Bool {
        self?.setAppearance(dark: dark, viewId: id)
      }
      result(nil)
    }
  }

  func setAppearance(dark: Bool, viewId: Int64) {
    views.object(forKey: NSNumber(value: viewId))?.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol)? {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(withViewIdentifier viewId: Int64, arguments args: Any?) -> NSView {
    let payload = args as? [String: Any]
    guard let html = payload?["html"] as? String,
          html.utf8.count <= 6 * 1024 * 1024 else {
      DispatchQueue.main.async { [events] in
        events.invokeMethod("status", arguments: ["viewId": viewId, "status": "error", "externalOriginCount": 0])
      }
      return NSTextField(labelWithString: "HTML 预览不可用。")
    }
    // External resources require the current API origin to be explicitly excluded.
    // Missing or malformed configuration falls back to an offline preview.
    let origins = (payload?["excludedOrigins"] as? [String]) ?? []
    let validOrigins = origins.count <= 16 && origins.allSatisfy { origin in
      guard let parts = URLComponents(string: origin),
        ["http", "https"].contains(parts.scheme?.lowercased() ?? ""),
        parts.host != nil, parts.user == nil, parts.password == nil,
        parts.query == nil, parts.fragment == nil, parts.path.isEmpty || parts.path == "/"
      else { return false }
      return origin.utf8.count <= 2048
    }
    let externalResources = (payload?["externalResources"] as? Bool == true)
      && !origins.isEmpty && validOrigins
    let asset = FlutterDartProject.lookupKey(forAsset: "assets/editor/html-preview.html")
    let entry = Bundle.main.bundleURL.appendingPathComponent(asset)
    guard FileManager.default.fileExists(atPath: entry.path) else {
      DispatchQueue.main.async { [events] in
        events.invokeMethod("status", arguments: ["viewId": viewId, "status": "error", "externalOriginCount": 0])
      }
      return NSTextField(labelWithString: "HTML 预览资源缺失，请重新安装应用。")
    }
    let autoHeight = payload?["autoHeight"] as? Bool == true
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    if autoHeight {
      let heightReceiver = HtmlPreviewHeightReceiver(entry: entry) { [events] height in
        DispatchQueue.main.async {
          events.invokeMethod("height", arguments: ["viewId": viewId, "height": height])
        }
      }
      config.userContentController.add(heightReceiver, name: OfflineHtmlView.heightMessageName)
    }
    let view = OfflineHtmlView(configuration: config, entry: entry, html: html,
      externalResources: externalResources, excludedOrigins: validOrigins ? origins : [],
      autoHeight: autoHeight) { [events] status, count in
        events.invokeMethod("status", arguments: ["viewId": viewId, "status": status, "externalOriginCount": count])
      }
    if autoHeight {
      view.setValue(false, forKey: "drawsBackground")
    }
    views.setObject(view, forKey: NSNumber(value: viewId))
    setAppearance(dark: payload?["dark"] as? Bool == true, viewId: viewId)
    view.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
    return view
  }
}

private final class HtmlPreviewHeightReceiver: NSObject, WKScriptMessageHandler {
  private let trustedEntry: URL
  private let onHeight: (Int) -> Void
  private var lastHeight: Int?

  init(entry: URL, onHeight: @escaping (Int) -> Void) {
    trustedEntry = entry.resolvingSymlinksInPath().standardizedFileURL
    self.onHeight = onHeight
  }

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame,
          let url = message.frameInfo.request.url, url.isFileURL,
          url.resolvingSymlinksInPath().standardizedFileURL == trustedEntry,
          let body = message.body as? [String: Any],
          let rawNumber = body["height"] as? NSNumber,
          CFGetTypeID(rawNumber) != CFBooleanGetTypeID() else {
      return
    }
    let raw = rawNumber.doubleValue
    guard raw.isFinite, raw > 0 else { return }
    let clamped = min(2400, max(80, Int(ceil(raw))))
    if let lastHeight, abs(clamped - lastHeight) <= 2 { return }
    lastHeight = clamped
    onHeight(clamped)
  }
}

private final class OfflineHtmlView: WKWebView, WKNavigationDelegate {
  static let heightMessageName = "dontskbHtmlPreviewHeight"

  private let entry: URL
  private let html: String
  private let externalResources: Bool
  private let excludedOrigins: [String]
  private let autoHeight: Bool
  private var initialized = false
  private let onStatus: (String, Int) -> Void

  init(configuration: WKWebViewConfiguration, entry: URL, html: String,
       externalResources: Bool, excludedOrigins: [String], autoHeight: Bool,
       onStatus: @escaping (String, Int) -> Void) {
    self.entry = entry.resolvingSymlinksInPath().standardizedFileURL
    self.html = html
    self.externalResources = externalResources
    self.excludedOrigins = excludedOrigins
    self.autoHeight = autoHeight
    self.onStatus = onStatus
    super.init(frame: .zero, configuration: configuration)
    navigationDelegate = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { return nil }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard !initialized, let url = webView.url, url.isFileURL,
      url.resolvingSymlinksInPath().standardizedFileURL == entry else { return }
    initialized = true
    let script = autoHeight
      ? """
        document.documentElement.style.overscrollBehavior = 'contain';
        return await window.dontskbHtmlPreviewOpen(source, externalResources, excludedOrigins, {
          autoHeight: true,
          onHeight: function(h) {
            window.webkit?.messageHandlers?.dontskbHtmlPreviewHeight?.postMessage({ height: h });
          }
        });
        """
      : "return await window.dontskbHtmlPreviewOpen(source, externalResources, excludedOrigins);"
    webView.callAsyncJavaScript(
      script,
      arguments: ["source": html, "externalResources": externalResources, "excludedOrigins": excludedOrigins],
      in: nil, in: .page
    ) { [weak self] result in
      if case .success(let value) = result, let report = value as? [String: Any],
         let status = report["status"] as? String, ["ready", "blocked", "error", "timeout"].contains(status),
         let count = report["externalOriginCount"] as? Int, count >= 0 {
        self?.onStatus(status, count)
      } else {
        self?.onStatus("error", 0)
      }
    }
  }

  func webView(
    _ webView: WKWebView,
    decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = navigationAction.request.url, let frame = navigationAction.targetFrame else {
      decisionHandler(.cancel)
      return
    }
    if frame.isMainFrame {
      let allowed = !initialized && url.isFileURL
        && url.resolvingSymlinksInPath().standardizedFileURL == entry
      decisionHandler(allowed ? .allow : .cancel)
      return
    }
    decisionHandler(url.absoluteString == "about:srcdoc" || url.absoluteString == "about:blank" ? .allow : .cancel)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    onStatus("error", 0)
  }
}

/// Renders an SVG attachment as an image resource in an offline document.
final class SvgPreviewHost: NSObject, FlutterPlatformViewFactory {
  private let messenger: FlutterBinaryMessenger

  init(messenger: FlutterBinaryMessenger) {
    self.messenger = messenger
    super.init()
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol)? {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(withViewIdentifier viewId: Int64, arguments args: Any?) -> NSView {
    let payload = args as? [String: Any]
    let data = (payload?["bytes"] as? FlutterStandardTypedData)?.data
    let backdrop = payload?["backdrop"] as? Int ?? 0xffffff
    let channel = FlutterMethodChannel(name: "dontskb/svg-preview/\(viewId)", binaryMessenger: messenger)
    return OfflineSvgView(data: data, backdrop: backdrop, channel: channel)
  }
}

private final class OfflineSvgView: WKWebView, WKNavigationDelegate {
  private let channel: FlutterMethodChannel
  private let world = WKContentWorld.world(name: "DontsKbSvgPreview")
  private var source: String?
  private var documentAdmitted = false
  private var decoded: Bool?
  private var pending: FlutterResult?

  init(data: Data?, backdrop: Int, channel: FlutterMethodChannel) {
    self.channel = channel
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.defaultWebpagePreferences.allowsContentJavaScript = false
    super.init(frame: .zero, configuration: config)
    allowsMagnification = true
    navigationDelegate = self
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self else {
        result(false)
        return
      }
      self.receive(call, result: result)
    }

    guard let data, !data.isEmpty, data.count <= 6 * 1024 * 1024 else {
      finish(false)
      return
    }
    source = "data:image/svg+xml;base64," + data.base64EncodedString()
    let background = Self.cssColor(backdrop)
    loadHTMLString("""
      <!doctype html>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
      <style>
      html, body { height: 100%; margin: 0; }
      body { display: grid; place-items: center; background: \(background); }
      img { display: block; max-width: 100%; max-height: 100vh; width: auto; height: auto; }
      </style>
      <img alt="" draggable="false">
      """, baseURL: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { return nil }

  deinit {
    pending?(false)
    channel.setMethodCallHandler(nil)
  }

  private static func cssColor(_ value: Int) -> String {
    String(format: "#%06x", value & 0xffffff)
  }

  private func receive(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "waitForImage":
      if let decoded {
        result(decoded)
      } else if pending == nil {
        pending = result
      } else {
        result(false)
      }
    case "backdrop":
      guard decoded == true, let rgb = call.arguments as? Int else {
        result(FlutterError(code: "invalid_preview", message: nil, details: nil))
        return
      }
      callAsyncJavaScript("document.body.style.backgroundColor = color;",
        arguments: ["color": Self.cssColor(rgb)], in: nil, in: world) { outcome in
          if case .failure = outcome {
            result(FlutterError(code: "invalid_preview", message: nil, details: nil))
          } else {
            result(nil)
          }
        }
    case "zoom":
      guard decoded == true, let action = call.arguments as? String else {
        result(FlutterError(code: "invalid_preview", message: nil, details: nil))
        return
      }
      let level: CGFloat
      switch action {
      case "larger": level = min(6, magnification * 1.25)
      case "smaller": level = max(0.5, magnification * 0.8)
      case "fit": level = 1
      default:
        result(FlutterMethodNotImplemented)
        return
      }
      setMagnification(level, centeredAt: NSPoint(x: bounds.midX, y: bounds.midY))
      result(nil)
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func finish(_ success: Bool) {
    guard decoded == nil else { return }
    decoded = success
    source = nil
    let waiting = pending
    pending = nil
    waiting?(success)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard webView.url?.absoluteString == "about:blank", let source else {
      finish(false)
      return
    }
    callAsyncJavaScript("""
      const image = document.querySelector('img');
      image.src = source;
      await image.decode();
      return image.naturalWidth > 0 && image.naturalHeight > 0;
      """, arguments: ["source": source], in: nil, in: world) { [weak self] outcome in
        if case .success(let value) = outcome, value as? Bool == true {
          self?.finish(true)
        } else {
          self?.finish(false)
        }
      }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    finish(false)
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    finish(false)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    finish(false)
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
               decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let initialDocument = !documentAdmitted && action.targetFrame?.isMainFrame == true
      && action.request.url?.absoluteString == "about:blank"
    if initialDocument { documentAdmitted = true }
    decisionHandler(initialDocument ? .allow : .cancel)
  }
}

/// The bundled reader runs in an isolated world. The document cannot run scripts,
/// navigate, or load resources other than its authorized preview media.
final class BlogPreviewHost: NSObject, FlutterPlatformViewFactory {
  private let events: FlutterMethodChannel
  private let world = WKContentWorld.world(name: "DontsKbBlogPreview")
  private lazy var shell = bundledAsset("index.html")
  private lazy var renderer = bundledAsset("preview.js")

  init(messenger: FlutterBinaryMessenger) {
    events = FlutterMethodChannel(name: "dontskb/blog-preview-events", binaryMessenger: messenger)
    super.init()
  }

  func createArgsCodec() -> (FlutterMessageCodec & NSObjectProtocol)? {
    FlutterStandardMessageCodec.sharedInstance()
  }

  private func bundledAsset(_ name: String) -> String? {
    let key = FlutterDartProject.lookupKey(forAsset: "assets/blog-preview/\(name)")
    return try? String(contentsOf: Bundle.main.bundleURL.appendingPathComponent(key), encoding: .utf8)
  }

  func create(withViewIdentifier viewId: Int64, arguments args: Any?) -> NSView {
    guard let payload = args as? [String: Any],
      let html = payload["html"] as? String, html.utf8.count <= 8 * 1024 * 1024,
      let content = payload["content"] as? [String: Any],
      let kind = content["kind"] as? String, ["post", "site"].contains(kind),
      let shell, let renderer, let head = shell.range(of: "<head>"),
      let rawMedia = payload["media"] as? [[String: Any]], rawMedia.count <= 100
    else {
      DispatchQueue.main.async { [events] in events.invokeMethod("failed", arguments: ["viewId": viewId]) }
      return NSTextField(labelWithString: "博客预览不可用。")
    }
    var media: [String: BlogPreviewSchemeHandler.Resource] = [:]
    var total = 0
    let allowedMime = Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"])
    for item in rawMedia {
      guard let key = item["key"] as? String, let uuid = UUID(uuidString: key),
        let mime = item["mimeType"] as? String, allowedMime.contains(mime),
        let typed = item["bytes"] as? FlutterStandardTypedData,
        typed.data.count > 0, typed.data.count <= 20 * 1024 * 1024
      else {
        DispatchQueue.main.async { [events] in events.invokeMethod("failed", arguments: ["viewId": viewId]) }
        return NSTextField(labelWithString: "博客预览资源无效。")
      }
      total += typed.data.count
      let id = uuid.uuidString.lowercased()
      guard total <= 64 * 1024 * 1024, media[id] == nil else {
        DispatchQueue.main.async { [events] in events.invokeMethod("failed", arguments: ["viewId": viewId]) }
        return NSTextField(labelWithString: "博客预览资源超出限制。")
      }
      media[id] = BlogPreviewSchemeHandler.Resource(data: typed.data, mime: mime)
    }
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    config.userContentController.addUserScript(WKUserScript(
      source: renderer, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: world
    ))
    config.userContentController.addScriptMessageHandler(
      BlogPreviewClipboard(), contentWorld: world, name: "copyBlogPreviewCode"
    )
    let state = BlogPreviewLoadState(viewId: viewId, events: events)
    let artworks = payload["artworks"] as? [String: String] ?? [:]
    let resources = BlogPreviewSchemeHandler(media: media, artworks: artworks, state: state)
    config.setURLSchemeHandler(resources, forURLScheme: "dontskb-blog-media")
    config.setURLSchemeHandler(resources, forURLScheme: "dontskb-blog-artwork")
    let view = BlogPreviewWebView(configuration: config, state: state, world: world, artworkURLs: Set(artworks.keys),
      input: ["content": content, "html": html])
    let policy = """
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src dontskb-blog-media: blob:; frame-src dontskb-blog-artwork:; form-action 'none'; base-uri 'none'">
      <meta name="referrer" content="no-referrer">
      """
    var document = shell
    document.insert(contentsOf: policy, at: head.upperBound)
    view.loadHTMLString(document, baseURL: nil)
    return view
  }
}

final class BlogPreviewClipboard: NSObject, WKScriptMessageHandlerWithReply {
  private let pasteboard: NSPasteboard

  init(pasteboard: NSPasteboard = .general) {
    self.pasteboard = pasteboard
  }

  func userContentController(_ userContentController: WKUserContentController,
      didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.absoluteString == "about:blank",
      let text = message.body as? String, text.utf8.count <= 8 * 1024 * 1024
    else { replyHandler(false, nil); return }
    pasteboard.clearContents()
    replyHandler(pasteboard.setString(text, forType: .string), nil)
  }
}

private final class BlogPreviewLoadState {
  let viewId: Int64
  let events: FlutterMethodChannel
  var failed = false
  init(viewId: Int64, events: FlutterMethodChannel) { self.viewId = viewId; self.events = events }
  func fail() {
    guard !failed else { return }
    failed = true
    events.invokeMethod("failed", arguments: ["viewId": viewId])
  }
}

private final class BlogPreviewSchemeHandler: NSObject, WKURLSchemeHandler {
  struct Resource { let data: Data; let mime: String }
  private let media: [String: Resource]
  private let artworks: [String: String]
  private let state: BlogPreviewLoadState
  init(media: [String: Resource], artworks: [String: String], state: BlogPreviewLoadState) {
    self.media = media
    self.artworks = artworks
    self.state = state
  }

  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    if let url = urlSchemeTask.request.url, url.scheme == "dontskb-blog-artwork", let source = artworks[url.absoluteString] {
      let policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; "
        + "img-src data: blob:; font-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'"
      if let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: [
        "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": policy,
        "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
      ]) {
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(Data(source.utf8))
        urlSchemeTask.didFinish()
        return
      }
    }
    guard let url = urlSchemeTask.request.url, url.scheme == "dontskb-blog-media",
      url.host == "preview", url.query == nil, url.fragment == nil,
      let uuid = UUID(uuidString: String(url.path.dropFirst())),
      let resource = media[uuid.uuidString.lowercased()]
    else {
      state.fail()
      urlSchemeTask.didFailWithError(NSError(domain: "DontsKbBlogPreview", code: 1))
      return
    }
    let response = URLResponse(url: url, mimeType: resource.mime, expectedContentLength: resource.data.count, textEncodingName: nil)
    urlSchemeTask.didReceive(response)
    urlSchemeTask.didReceive(resource.data)
    urlSchemeTask.didFinish()
  }
  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

private final class BlogPreviewWebView: WKWebView, WKNavigationDelegate {
  private let state: BlogPreviewLoadState
  private let world: WKContentWorld
  private var input: [String: Any]?
  private let artworkURLs: Set<String>
  init(configuration: WKWebViewConfiguration, state: BlogPreviewLoadState,
       world: WKContentWorld, artworkURLs: Set<String>, input: [String: Any]) {
    self.state = state
    self.world = world
    self.input = input
    self.artworkURLs = artworkURLs
    super.init(frame: .zero, configuration: configuration)
    navigationDelegate = self
  }
  @available(*, unavailable) required init?(coder: NSCoder) { return nil }
  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if let url = navigationAction.request.url, url.scheme == "dontskb-blog-artwork",
      navigationAction.targetFrame?.isMainFrame == false, navigationAction.sourceFrame.isMainFrame,
      navigationAction.navigationType == .other, artworkURLs.contains(url.absoluteString) {
      decisionHandler(.allow)
      return
    }
    guard let url = navigationAction.request.url, navigationAction.targetFrame?.isMainFrame == true,
      input != nil, url.absoluteString == "about:blank", navigationAction.navigationType == .other
    else { decisionHandler(.cancel); return }
    decisionHandler(.allow)
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard let input, !state.failed else { return }
    self.input = nil
    callAsyncJavaScript(
      "return await globalThis.renderDontsKbBlogPreview(content, html);",
      arguments: input, in: nil, in: world
    ) { [state] result in
      guard !state.failed else { return }
      if (try? result.get()) as? Bool == true {
        state.events.invokeMethod("ready", arguments: ["viewId": state.viewId])
      } else {
        state.fail()
      }
    }
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    state.fail()
  }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    state.fail()
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    state.fail()
  }
}
