import Foundation
import Sparkle

/// Owns Sparkle's scheduled and manual update checks for the application.
@MainActor
final class UpdaterController: NSObject, SPUUpdaterDelegate {
  private var controller: SPUStandardUpdaterController?
  private var configuredFeed: URL?

  func start() -> String? {
    if controller != nil { return nil }
    guard let configuration = UpdaterConfiguration.validated(info: Bundle.main.infoDictionary ?? [:]) else {
      return "更新尚未配置，请稍后再试。"
    }
    configuredFeed = configuration.feedURL
    let next = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil)
    do {
      try next.updater.start()
    } catch {
      configuredFeed = nil
      return "无法启动更新检查，请稍后重试。"
    }
    controller = next
    return nil
  }

  /// Returns a reason for the UI if Sparkle cannot accept the request.
  func checkForUpdates() -> String? {
    if let error = start() { return error }
    guard let updater = controller?.updater else { return "更新检查不可用。" }
    updater.checkForUpdates()
    return nil
  }

  // Pin the runtime URL to the validated compiled value, ignoring legacy user-default overrides.
  func feedURLString(for updater: SPUUpdater) -> String? {
    configuredFeed?.absoluteString
  }
}
