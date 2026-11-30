import FlutterMacOS
import Security

enum LegacyAgentSubmissions {
  static func register(messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "dontskb/legacy-agent-submissions", binaryMessenger: messenger)
      .setMethodCallHandler { call, result in
        guard call.method == "listKeys" else {
          result(FlutterMethodNotImplemented)
          return
        }
        DispatchQueue.global(qos: .utility).async {
          // The legacy file-based Keychain supports returning attributes for all matches.
          let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: "com.ddonts.dontskb.flutter.agent-submissions",
            kSecMatchLimit: kSecMatchLimitAll,
            kSecReturnAttributes: true,
          ]
          var items: CFTypeRef?
          let status = SecItemCopyMatching(query as CFDictionary, &items)
          let rows = items as? [[CFString: Any]]
          DispatchQueue.main.async {
            if status == errSecItemNotFound {
              result([String]())
            } else if status == errSecSuccess, let rows {
              result(rows.compactMap { $0[kSecAttrAccount] as? String }
                .filter { $0.hasPrefix("agent-submission.v1:") })
            } else {
              result(FlutterError(code: "legacy_keychain", message: "无法读取旧版消息索引", details: Int(status)))
            }
          }
        }
      }
  }
}
