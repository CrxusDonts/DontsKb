import Cocoa
import FlutterMacOS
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
