import Cocoa
import FlutterMacOS
import WebKit
import XCTest
@testable import DontsKb_Flutter

final class RunnerTests: XCTestCase {
  // An isolated pasteboard keeps the user's actual clipboard intact.
  private let pasteboard = NSPasteboard.withUniqueName()

  override func tearDown() {
    pasteboard.releaseGlobally()
    super.tearDown()
  }

  private func response(from call: (@escaping FlutterResult) -> Void) -> Any? {
    let completed = expectation(description: "File input responded")
    var value: Any?
    call { value = $0; completed.fulfill() }
    wait(for: [completed], timeout: 5)
    return value
  }

  private func clipboardValue() -> Any? {
    response { CoverImageInput.readClipboard(pasteboard, window: nil, result: $0) }
  }

  func testPastedScreenshotAndFinderFile() throws {
    let png = try XCTUnwrap(Data(base64Encoded:
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZegAAAABJRU5ErkJggg=="))
    XCTAssertTrue(pasteboard.setData(png, forType: .png))
    let screenshot = try XCTUnwrap(clipboardValue() as? [String: Any])
    XCTAssertEqual(screenshot["filename"] as? String, "剪贴板图片.png")
    XCTAssertEqual((screenshot["bytes"] as? FlutterStandardTypedData)?.data, png)

    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let image = folder.appendingPathComponent("封面 1.png")
    try png.write(to: image)
    pasteboard.clearContents()
    XCTAssertTrue(pasteboard.writeObjects([image as NSURL]))
    let file = try XCTUnwrap(clipboardValue() as? [String: Any])
    XCTAssertEqual(file["filename"] as? String, image.lastPathComponent)
    XCTAssertEqual((file["bytes"] as? FlutterStandardTypedData)?.data, png)
    let picked = response { CoverImageInput.readPath(image.path, window: nil, result: $0) }
    XCTAssertEqual(((picked as? [String: Any])?["bytes"] as? FlutterStandardTypedData)?.data, png)

    pasteboard.clearContents()
    XCTAssertTrue(pasteboard.writeObjects([image as NSURL, folder as NSURL]))
    XCTAssertEqual((clipboardValue() as? FlutterError)?.code, "multiple_files")

    pasteboard.clearContents()
    XCTAssertTrue(pasteboard.setString(image.path, forType: .string))
    XCTAssertNil(clipboardValue())
  }

  func testPathResolvesOnlyLocalFiles() throws {
    let url = try CoverImageInput.fileURL(for: "file:///tmp/image%20one.png")
    XCTAssertEqual(url.path, "/tmp/image one.png")
    XCTAssertEqual(try CoverImageInput.fileURL(for: "~/Desktop/a.png").lastPathComponent, "a.png")
    for input in ["https://example.test/photo.jpg", "file://remote/tmp/image.png", "../relative.png", "/tmp/\0abc"] {
      XCTAssertThrowsError(try CoverImageInput.fileURL(for: input))
    }
  }

  @MainActor
  func testBlogArtworkRunsInsideAnOfflineSandbox() async throws {
    let controller = try XCTUnwrap(NSApp.windows.compactMap { $0.contentViewController as? FlutterViewController }.first)
    let host = BlogPreviewHost(messenger: controller.engine.binaryMessenger)
    let url = "dontskb-blog-artwork://preview/\(UUID().uuidString.lowercased())"
    let source = """
      <!doctype html><link rel="stylesheet" href="data:text/css,svg%7Bcolor%3A%23112233%7D">
      <svg><text>作品</text></svg><script src="data:text/javascript,window.workLoaded%3Dtrue"></script>
      <script>
        let blocked = false;
        document.addEventListener('securitypolicyviolation', event => {
          if (event.effectiveDirective === 'connect-src') blocked = true;
        });
        fetch('https://network.invalid/preview').then(() => false, () => true).then(offline =>
          setInterval(() => parent.postMessage({color:getComputedStyle(document.querySelector('svg')).color,
            title:document.querySelector('text').textContent, offline: offline && blocked, workLoaded: !!window.workLoaded,
            bridge:!!globalThis.webkit?.messageHandlers?.copyBlogPreviewCode}, '*'), 50))
      </script>
      """
    let result = host.create(withViewIdentifier: 420, arguments: [
      "content": ["kind": "post", "title": "发布预览", "summary": ""],
      "html": "<figure><iframe title=\"作品\" height=\"375\" sandbox=\"allow-scripts\" src=\"\(url)\"></iframe></figure>",
      "artworks": [url: source], "media": [],
    ])
    let webView = try XCTUnwrap(result as? WKWebView)
    // The page world observes the opaque child's report without a native bridge.
    for _ in 0..<100 {
      if (try? await webView.evaluateJavaScript("document.querySelector('iframe') !== null")) as? Bool == true { break }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    let report = try await webView.callAsyncJavaScript("""
      return await new Promise(resolve => {
        setTimeout(() => resolve(null), 3000);
        window.addEventListener('message', event => {
          const frame = document.querySelector('iframe');
          if (event.source === frame?.contentWindow) resolve({...event.data, origin:event.origin,
            isolated:frame.contentDocument === null, height:frame.height});
        });
      });
      """, arguments: [:], in: nil, contentWorld: .page)
    let data = try XCTUnwrap(report as? [String: Any])
    XCTAssertEqual(data["color"] as? String, "rgb(17, 34, 51)")
    XCTAssertEqual(data["workLoaded"] as? Bool, true)
    XCTAssertEqual(data["title"] as? String, "作品")
    XCTAssertEqual(data["bridge"] as? Bool, false)
    XCTAssertEqual(data["isolated"] as? Bool, true)
    XCTAssertEqual(data["offline"] as? Bool, true)
    XCTAssertEqual(data["origin"] as? String, "null")
    XCTAssertEqual(data["height"] as? String, "375")
  }

  @MainActor
  func testHtmlArtifactFollowsPageAppearanceWithoutReloading() async throws {
    let controller = try XCTUnwrap(NSApp.windows.compactMap { $0.contentViewController as? FlutterViewController }.first)
    let host = HtmlPreviewHost(messenger: controller.engine.binaryMessenger)
    let html = """
      <style>body{--scheme:light}@media(prefers-color-scheme:dark){body{--scheme:dark}}</style>
      <input id="draft"><script>
        const media = matchMedia('(prefers-color-scheme:dark)');
        const initialDark = media.matches;
        const initialCss = getComputedStyle(document.body).getPropertyValue('--scheme');
        let changes = 0;
        media.addEventListener('change', () => changes++);
        addEventListener('message', event => {
          if (event.source !== parent || event.data?.type !== 'probe') return;
          if (event.data.edit) document.querySelector('#draft').value = 'unfinished';
          parent.postMessage({type:'result',dark:media.matches,initialDark,initialCss,changes,
            css:getComputedStyle(document.body).getPropertyValue('--scheme'),
            draft:document.querySelector('#draft').value}, '*');
        });
      </script>
      """
    let view = try XCTUnwrap(host.create(withViewIdentifier: 421, arguments: ["html": html, "dark": true]) as? WKWebView)
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 200),
                          styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.appearance = NSAppearance(named: .aqua)
    window.contentView = view
    window.orderBack(nil)
    defer { window.close() }

    func probe(dark: Bool, edit: Bool) async throws -> [String: Any] {
      let report = try await view.callAsyncJavaScript("""
        return await new Promise(resolve => {
          const send = () => document.querySelector('iframe')?.contentWindow.postMessage({type:'probe',edit}, '*');
          const timer = setInterval(send, 50);
          const finish = data => {
            clearInterval(timer); clearTimeout(timeout);
            removeEventListener('message', receive); resolve(data);
          };
          const receive = event => {
            if (event.source === document.querySelector('iframe')?.contentWindow && event.data?.type === 'result'
                && event.data.dark === dark && event.data.css === (dark ? 'dark' : 'light')) finish(event.data);
          };
          const timeout = setTimeout(() => finish(null), 5000);
          addEventListener('message', receive); send();
        });
        """, arguments: ["dark": dark, "edit": edit], in: nil, contentWorld: .page)
      return try XCTUnwrap(report as? [String: Any])
    }
    for _ in 0..<100 {
      if (try? await view.evaluateJavaScript("!!document.querySelector('iframe')")) as? Bool == true { break }
      try await Task.sleep(nanoseconds: 50_000_000)
    }
    let initial = try await probe(dark: true, edit: true)
    XCTAssertEqual(initial["initialDark"] as? Bool, true)
    XCTAssertEqual(initial["initialCss"] as? String, "dark")
    let initialChanges = try XCTUnwrap(initial["changes"] as? Int)
    window.appearance = NSAppearance(named: .darkAqua)
    host.setAppearance(dark: false, viewId: 421)
    let light = try await probe(dark: false, edit: false)
    XCTAssertEqual(light["draft"] as? String, "unfinished")
    XCTAssertEqual(light["changes"] as? Int, initialChanges + 1)
    window.appearance = NSAppearance(named: .aqua)
    let fixed = try await probe(dark: false, edit: false)
    XCTAssertEqual(fixed["changes"] as? Int, initialChanges + 1)
    host.setAppearance(dark: true, viewId: 421)
    let dark = try await probe(dark: true, edit: false)
    XCTAssertEqual(dark["draft"] as? String, "unfinished")
    XCTAssertEqual(dark["changes"] as? Int, initialChanges + 2)
  }

  func testOversizeFileIsRejected() throws {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    XCTAssertTrue(FileManager.default.createFile(atPath: url.path, contents: nil))
    defer { try? FileManager.default.removeItem(at: url) }
    let file = try FileHandle(forWritingTo: url)
    try file.truncate(atOffset: 6 * 1024 * 1024 + 1)
    try file.close()
    let value = response { CoverImageInput.readPath(url.path, window: nil, result: $0) }
    XCTAssertEqual((value as? FlutterError)?.code, "cover_file_unavailable")
  }
}
