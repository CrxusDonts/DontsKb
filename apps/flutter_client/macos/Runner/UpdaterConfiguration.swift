import Foundation

/// Values are compiled into the app bundle; neither value is a secret.
struct UpdaterConfiguration {
  let feedURL: URL
  let publicKey: String

  static func validated(info: [String: Any]) -> UpdaterConfiguration? {
    guard
      let rawURL = info["SUFeedURL"] as? String,
      rawURL == rawURL.trimmingCharacters(in: .whitespacesAndNewlines),
      !rawURL.isEmpty,
      let parts = URLComponents(string: rawURL),
      parts.scheme?.lowercased() == "https",
      let host = parts.host, !host.isEmpty,
      parts.user == nil, parts.password == nil, parts.fragment == nil,
      let url = parts.url,
      let key = info["SUPublicEDKey"] as? String,
      key == key.trimmingCharacters(in: .whitespacesAndNewlines),
      let decoded = Data(base64Encoded: key), decoded.count == 32,
      decoded.base64EncodedString() == key
    else { return nil }
    return UpdaterConfiguration(feedURL: url, publicKey: key)
  }
}
