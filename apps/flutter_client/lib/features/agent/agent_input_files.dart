import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:mime/mime.dart';

import '../../platform/pasteboard.dart';
import 'agent_controller.dart';
import 'agent_input_uploads.dart';

typedef _AttachmentScope = ({String? conversation, Object? account});

/// Acquires local attachments and transfers the bytes to the upload queue.
class AgentInputFiles extends ChangeNotifier {
  AgentInputFiles({
    required this.controller,
    required this.uploads,
    required this.account,
    required this.canAttach,
    required this.onNotice,
  });

  final AgentController controller;
  final AgentInputUploads uploads;
  final Object? Function() account;
  final bool Function() canAttach;
  final ValueChanged<String> onNotice;
  bool _selecting = false;
  bool _disposed = false;

  bool get selecting => _selecting;
  _AttachmentScope get _scope =>
      (conversation: controller.id, account: account());

  bool _isCurrent(_AttachmentScope scope) => !_disposed && _scope == scope;

  void _setSelecting(bool selecting) {
    if (_disposed) return;
    _selecting = selecting;
    notifyListeners();
  }

  Future<void> pick() async {
    if (!canAttach()) return;
    final scope = _scope;
    _setSelecting(true);
    try {
      final files = await openFiles();
      if (_isCurrent(scope)) await _readFiles(files, scope);
    } catch (e) {
      if (_isCurrent(scope)) onNotice('无法选择文件：$e');
    } finally {
      _setSelecting(false);
    }
  }

  Future<void> receive(List<DropItem> files) async {
    if (!canAttach()) return;
    final scope = _scope;
    _setSelecting(true);
    try {
      await _readFiles(files, scope);
    } finally {
      _setSelecting(false);
    }
  }

  Future<void> _readFiles(List<XFile> files, _AttachmentScope scope) async {
    for (final file in files) {
      if (!_isCurrent(scope) ||
          ((controller.busy || controller.hasUnresolvedSubmission) &&
              !controller.canQueueSubmission)) {
        return;
      }
      if (uploads.entries.length >= 5) {
        onNotice('单次任务最多附加 5 个本地文件。');
        break;
      }
      if (file is DropItemDirectory) {
        onNotice('请选择文件，暂不支持文件夹。');
        continue;
      }
      final bookmark = file is DropItem ? file.extraAppleBookmark : null;
      var accessed = false;
      try {
        if (bookmark != null && bookmark.isNotEmpty) {
          accessed = await DesktopDrop.instance
              .startAccessingSecurityScopedResource(bookmark: bookmark);
          if (!accessed) throw StateError('无法获得文件访问权限');
        }
        final length = await file.length();
        if (length == 0 || length > 6 * 1024 * 1024) {
          throw ArgumentError('文件为空或超过 6 MiB');
        }
        final bytes = await file.readAsBytes();
        if (!_isCurrent(scope) ||
            ((controller.busy || controller.hasUnresolvedSubmission) &&
                !controller.canQueueSubmission)) {
          return;
        }
        final id = uploads.add(
          file.name,
          lookupMimeType(file.name, headerBytes: bytes) ??
              'application/octet-stream',
          bytes,
        );
        uploads.start(id);
      } catch (e) {
        if (_isCurrent(scope)) onNotice('无法读取「${file.name}」：$e');
      } finally {
        if (accessed && bookmark != null) {
          await DesktopDrop.instance.stopAccessingSecurityScopedResource(
            bookmark: bookmark,
          );
        }
      }
    }
  }

  Future<void> pasteImage() async {
    if (!canAttach()) return;
    if (uploads.entries.length >= 5) {
      onNotice('单次任务最多附加 5 个本地文件。');
      return;
    }
    final scope = _scope;
    _setSelecting(true);
    try {
      final bytes = await readClipboardImage();
      if (!_isCurrent(scope)) return;
      if (bytes == null) {
        onNotice('剪贴板中没有图片。');
        return;
      }
      final id = uploads.add('剪贴板图片.png', 'image/png', bytes);
      uploads.start(id);
    } catch (e) {
      if (_isCurrent(scope)) onNotice('无法粘贴图片：$e');
    } finally {
      _setSelecting(false);
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
