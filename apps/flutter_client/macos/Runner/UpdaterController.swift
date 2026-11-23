import Foundation
import Sparkle

/// Retain this object for the lifetime of the window/application. All methods run on the main actor.
@MainActor
final class UpdaterController: NSObject, SPUUpdaterDelegate {
  private var controller: SPUStandardUpdaterController?
  private var configuredFeed: URL?

  /// Returns nil if Sparkle accepted the explicit user request, otherwise a reason for the UI.
  func checkForUpdates() -> String? {
    guard let configuration = UpdaterConfiguration.validated(info: Bundle.main.infoDictionary ?? [:]) else {
      return "更新尚未配置，请稍后再试。"
    }
    if controller == nil {
      configuredFeed = configuration.feedURL
      let next = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil)
      // Manual-only is an application policy. Do this before Sparkle starts its update cycle.
      next.updater.automaticallyChecksForUpdates = false
      next.updater.automaticallyDownloadsUpdates = false
      do {
        try next.updater.start()
      } catch {
        configuredFeed = nil
        return "无法启动更新检查，请稍后重试。"
      }
      controller = next
    }
    guard let updater = controller?.updater else { return "更新检查不可用。" }
    updater.checkForUpdates()
    return nil
  }

  // Pin the runtime URL to the validated compiled value, ignoring legacy user-default overrides.
  func feedURLString(for updater: SPUUpdater) -> String? {
    configuredFeed?.absoluteString
  }
}
