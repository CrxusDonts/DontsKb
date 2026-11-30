import Cocoa
import FlutterMacOS

@main
class AppDelegate: FlutterAppDelegate {
  @MainActor private(set) lazy var updater = UpdaterController()

  override func applicationDidFinishLaunching(_ notification: Notification) {
    super.applicationDidFinishLaunching(notification)
    _ = updater.start()
  }

  override func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    true
  }

  override func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard let channel = MainFlutterWindow.lifecycle else { return .terminateNow }
    channel.invokeMethod("canLeave", arguments: nil) { result in
      sender.reply(toApplicationShouldTerminate: result as? Bool == true
        || result as? NSObject == FlutterMethodNotImplemented)
    }
    return .terminateLater
  }

  override func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool {
    true
  }
}
