import Cocoa
import FlutterMacOS
import UniformTypeIdentifiers

enum CoverImageInput {
  private static let byteLimit = 6 * 1024 * 1024

  enum FileError: LocalizedError {
    case invalidPath, unreadable, permission, notFile, size
    var errorDescription: String? {
      switch self {
      case .invalidPath: return "请输入本机图片的完整路径。"
      case .unreadable: return "无法读取图片，请确认文件仍在原位置。"
      case .permission: return "请选择该图片以允许读取。"
      case .notFile: return "请选择单个图片文件。"
      case .size: return "请选择不超过 6 MiB 的非空图片。"
      }
    }
  }

  static func fileURL(for input: String) throws -> URL {
    let path = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !path.contains("\0") else { throw FileError.invalidPath }
    if path.lowercased().hasPrefix("file:") {
      guard let components = URLComponents(string: path), components.scheme?.lowercased() == "file",
        (components.host ?? "").isEmpty || components.host?.lowercased() == "localhost",
        components.user == nil, components.password == nil, components.port == nil,
        components.query == nil, components.fragment == nil, components.path.hasPrefix("/"),
        !components.path.contains("\0") else { throw FileError.invalidPath }
      return URL(fileURLWithPath: components.path).standardizedFileURL
    }
    if path.hasPrefix("~/"), let home = getpwuid(getuid())?.pointee.pw_dir {
      return URL(fileURLWithPath: String(cString: home), isDirectory: true)
        .appendingPathComponent(String(path.dropFirst(2))).standardizedFileURL
    }
    guard path.hasPrefix("/") else { throw FileError.invalidPath }
    return URL(fileURLWithPath: path).standardizedFileURL
  }

  private static func readFile(_ url: URL) throws -> [String: Any] {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let fd = open(url.path, O_RDONLY | O_NONBLOCK | O_CLOEXEC)
    guard fd >= 0 else {
      throw errno == EPERM || errno == EACCES ? FileError.permission : FileError.unreadable
    }
    let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    var info = stat()
    guard fstat(fd, &info) == 0, (info.st_mode & S_IFMT) == S_IFREG else { throw FileError.notFile }
    guard info.st_size > 0, info.st_size <= byteLimit else { throw FileError.size }
    guard let data = try file.read(upToCount: byteLimit + 1), !data.isEmpty,
      data.count <= byteLimit else { throw FileError.size }
    guard data.count == info.st_size else { throw FileError.unreadable }
    return ["filename": url.lastPathComponent, "bytes": FlutterStandardTypedData(bytes: data)]
  }

  static func readPath(_ input: String, window: NSWindow?, result: @escaping FlutterResult) {
    do {
      let url = try fileURL(for: input)
      read(url, window: window, result: result)
    } catch {
      result(FlutterError(code: "invalid_image_path", message: FileError.invalidPath.localizedDescription, details: nil))
    }
  }

  private static func read(_ url: URL, window: NSWindow?, result: @escaping FlutterResult) {
    DispatchQueue.global(qos: .userInitiated).async {
      let outcome = Result { try readFile(url) }
      DispatchQueue.main.async {
        switch (outcome, window) {
        case (.success(let file), _):
          result(file)
        case (.failure(FileError.permission), let window?):
          requestAccess(to: url, window: window, result: result)
        case (.failure(let error), _):
          let message = (error as? FileError)?.localizedDescription ?? FileError.unreadable.localizedDescription
          result(FlutterError(code: "cover_file_unavailable", message: message, details: nil))
        }
      }
    }
  }

  private static func requestAccess(to url: URL, window: NSWindow, result: @escaping FlutterResult) {
    // Typing a path grants no sandbox access. Let the user confirm in the system picker.
    let panel = NSOpenPanel()
    panel.directoryURL = url.deletingLastPathComponent()
    panel.nameFieldStringValue = url.lastPathComponent
    panel.allowedContentTypes = ["png", "jpg", "webp", "gif", "avif"].compactMap { UTType(filenameExtension: $0) }
    panel.message = FileError.permission.localizedDescription
    panel.beginSheetModal(for: window) { response in
      guard response == .OK, let selected = panel.url else { result(nil); return }
      read(selected, window: nil, result: result)
    }
  }

  static func readClipboard(_ pasteboard: NSPasteboard, window: NSWindow?, result: @escaping FlutterResult) {
    let urls = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
    guard urls.count <= 1, (pasteboard.pasteboardItems?.count ?? 0) <= 1 else {
      result(FlutterError(code: "multiple_files", message: "每次请选择一张封面图片。", details: nil))
      return
    }
    if let url = urls.first {
      read(url, window: window, result: result)
      return
    }
    for (type, ext) in [("public.png","png"), ("public.jpeg","jpg"), ("org.webmproject.webp","webp"),
                        ("com.compuserve.gif","gif"), ("public.avif","avif")] {
      if let data = pasteboard.data(forType: NSPasteboard.PasteboardType(type)) {
        guard !data.isEmpty, data.count <= byteLimit else {
          result(FlutterError(code: "clipboard_image_size", message: FileError.size.localizedDescription, details: nil))
          return
        }
        result(["filename": "剪贴板图片.\(ext)", "bytes": FlutterStandardTypedData(bytes: data)])
        return
      }
    }
    readPasteboardImage({ value in
      if let data = value as? FlutterStandardTypedData {
        result(["filename": "剪贴板图片.png", "bytes": data])
      } else {
        result(value)
      }
    }, pasteboard: pasteboard)
  }
}
