import FlutterMacOS
import Foundation
import JavaScriptCore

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
