import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
import 'package:mime/mime.dart';
import 'package:uuid/uuid.dart';

import '../data/asset_service.dart';

enum EditorFileKind { auto, image, attachment }

const editorImageMimeTypes = {
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
};

typedef EditorTransferFile = ({
  Uint8List bytes,
  String filename,
  String mimeType,
  bool image,
});

String? _avifMime(Uint8List bytes) {
  if (bytes.length < 16 ||
      ascii.decode(bytes.sublist(4, 8), allowInvalid: true) != 'ftyp') {
    return null;
  }
  final size = ByteData.sublistView(bytes).getUint32(0);
  if (size < 16 || size > bytes.length || size % 4 != 0) return null;
  bool avifAt(int start) =>
      bytes[start] == 0x61 &&
      bytes[start + 1] == 0x76 &&
      bytes[start + 2] == 0x69 &&
      (bytes[start + 3] == 0x66 || bytes[start + 3] == 0x73);
  if (avifAt(8)) return 'image/avif';
  for (var start = 16; start < size; start += 4) {
    if (avifAt(start)) return 'image/avif';
  }
  return null;
}

EditorTransferFile editorFileInput(
  Uint8List bytes,
  String name,
  EditorFileKind kind, {
  String? declaredMime,
}) {
  final stripped = name
      .split(RegExp(r'[/\\]'))
      .last
      .replaceAll(RegExp(r'[\x00-\x1f\x7f]'), '')
      .trim();
  final filename = stripped.isEmpty
      ? (kind == EditorFileKind.image ? '图片' : '附件')
      : stripped;
  if (bytes.isEmpty || bytes.length > AssetService.maxUploadBytes) {
    throw const FormatException('请选择不超过 6 MiB 的非空文件。');
  }
  final magic = _avifMime(bytes) ?? lookupMimeType('', headerBytes: bytes);
  final image =
      editorImageMimeTypes.contains(magic) && kind != EditorFileKind.attachment;
  if (kind == EditorFileKind.image && !image) {
    throw const FormatException('请选择有效的 PNG、JPEG、GIF、WebP 或 AVIF 图片。');
  }
  final expected = declaredMime?.toLowerCase().trim();
  if (kind == EditorFileKind.image &&
      expected != null &&
      expected.isNotEmpty &&
      expected != 'application/octet-stream' &&
      expected != magic) {
    throw const FormatException('图片内容与标注类型不符。');
  }
  final inferred = lookupMimeType(filename);
  return (
    bytes: bytes,
    filename: filename,
    mimeType:
        magic ??
        (expected != null &&
                expected != 'application/octet-stream' &&
                RegExp(r'^[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+$')
                    .hasMatch(expected)
            ? expected
            : inferred ?? 'application/octet-stream'),
    image: image,
  );
}

EditorTransferFile decodeEditorTransfer(
  Map<String, dynamic> event,
  EditorFileKind kind,
) {
  final encoded = event['bytes'],
      filename = event['filename'],
      mime = event['mimeType'];
  if (encoded is! String ||
      encoded.length > ((AssetService.maxUploadBytes + 2) ~/ 3) * 4 ||
      filename is! String ||
      mime is! String) {
    throw const FormatException('附件数据无效。');
  }
  final Uint8List bytes;
  try {
    bytes = base64Decode(encoded);
  } on FormatException {
    throw const FormatException('附件数据无效。');
  }
  return editorFileInput(bytes, filename, kind, declaredMime: mime);
}

class _Transfer {
  _Transfer(this.id, this.scope, this.assets, this.kind, this.source)
    : operation = const Uuid().v4();
  final int id;
  final Object scope;
  final AssetService assets;
  final EditorFileKind kind;
  final String source, operation;
  EditorTransferFile? file;
  Map<String, dynamic>? asset;
  bool sending = false;
  Timer? acknowledgement;
}

/// Holds independent uploads until the current editor confirms each insertion.
class EditorAssetTransfers {
  EditorAssetTransfers({
    required this.assets,
    required this.currentScope,
    required this.canStart,
    required this.pickFile,
    required this.send,
    required this.notice,
    required this.onChanged,
  });

  final AssetService? Function() assets;
  final Object? Function() currentScope;
  final bool Function() canStart;
  final Future<XFile?> Function(EditorFileKind) pickFile;
  final Future<void> Function(Map<String, Object?>) send;
  final void Function(String) notice;
  final void Function() onChanged;
  final _items = <int, _Transfer>{};
  int? _picker;
  bool get pending => _items.isNotEmpty;

  Future<void> event(Map<String, dynamic> event) async {
    final id = event['requestId'];
    if (id is! int || id < 1) return;
    if (event['type'] == 'assetTransferStart') {
      await _start(id, event);
      return;
    }
    final item = _items[id];
    if (item == null) return;
    if (!_current(item)) {
      _finish(id);
      return;
    }
    switch (event['type']) {
      case 'assetTransferData':
        if (item.file != null || item.source == 'picker') return;
        try {
          item.file = decodeEditorTransfer(event, item.kind);
          await _upload(item);
        } on FormatException catch (error) {
          await _reject(item, error.message);
        }
      case 'assetTransferRetry':
        await _upload(item);
      case 'assetTransferReadFailed':
        final message = event['message'];
        await _reject(
          item,
          message is String && message.length <= 100
              ? message
              : '无法读取附件，请重新选择。',
        );
      case 'assetTransferInserted':
      case 'assetTransferCancel':
        _finish(id);
    }
  }

  Future<void> _start(int id, Map<String, dynamic> event) async {
    if (_items.containsKey(id)) return;
    final scope = currentScope();
    final service = assets();
    final source = event['source'];
    final kind = EditorFileKind.values.asNameMap()[event['kind']];
    if (scope == null ||
        service == null ||
        !canStart() ||
        kind == null ||
        source is! String ||
        !{'picker', 'paste', 'drop'}.contains(source) ||
        (source == 'picker' && _picker != null)) {
      await send({'type': 'cancelAssetTransfer', 'requestId': id});
      return;
    }
    final item = _Transfer(id, scope, service, kind, source);
    _items[id] = item;
    onChanged();
    if (source != 'picker') return;
    _picker = id;
    try {
      final file = await pickFile(kind);
      if (!_current(item)) return;
      if (file == null) {
        await _reject(item);
        return;
      }
      final length = await file.length();
      if (length <= 0 || length > AssetService.maxUploadBytes) {
        throw const FormatException('请选择不超过 6 MiB 的非空文件。');
      }
      final bytes = await file.readAsBytes();
      if (!_current(item)) return;
      item.file = editorFileInput(bytes, file.name, kind);
    } on FormatException catch (error) {
      if (_current(item)) await _reject(item, error.message);
    } on Exception {
      if (_current(item)) await _reject(item, '无法读取附件，请重新选择。');
    } finally {
      if (_picker == id) _picker = null;
    }
    if (_current(item)) await _upload(item);
  }

  bool _current(_Transfer item) =>
      identical(_items[item.id], item) && currentScope() == item.scope;

  Future<void> _upload(_Transfer item) async {
    final file = item.file;
    if (file == null || item.sending || !_current(item)) return;
    item.sending = true;
    await send({'type': 'assetTransferUploading', 'requestId': item.id});
    if (!_current(item)) return;
    try {
      item.asset ??= await item.assets.upload(
        filename: file.filename,
        mimeType: file.mimeType,
        bytes: file.bytes,
        kind: file.image ? 'image' : 'attachment',
        operationId: item.operation,
      );
      if (!_current(item)) return;
      final asset = item.asset!;
      item.acknowledgement?.cancel();
      item.acknowledgement = Timer(const Duration(seconds: 5), () {
        if (_current(item)) {
          unawaited(_fail(item, '附件已上传，尚未确认插入。可重试。'));
        }
      });
      await send({
        'type': 'insertTransferredAsset',
        'requestId': item.id,
        'assetId': asset['id'],
        'filename': asset['fileName'] ?? file.filename,
        'mimeType': asset['contentType'] ?? file.mimeType,
        'size': asset['size'] ?? file.bytes.length,
        'image': file.image,
      });
    } on Exception {
      if (_current(item)) await _fail(item, '上传未确认，可重试。');
    }
  }

  Future<void> _fail(_Transfer item, String message) {
    item.sending = false;
    item.acknowledgement?.cancel();
    return send({
      'type': 'assetTransferFailed',
      'requestId': item.id,
      'message': message,
    });
  }

  Future<void> _reject(_Transfer item, [String? message]) async {
    _finish(item.id);
    await send({'type': 'cancelAssetTransfer', 'requestId': item.id});
    if (message != null && currentScope() == item.scope) notice(message);
  }

  void _finish(int id) {
    final item = _items.remove(id);
    if (item == null) return;
    item.acknowledgement?.cancel();
    onChanged();
  }

  void cancelStale() {
    for (final item in _items.values.toList()) {
      if (!_current(item)) unawaited(_reject(item));
    }
  }

  void clear() {
    for (final item in _items.values) {
      item.acknowledgement?.cancel();
    }
    _items.clear();
    _picker = null;
    onChanged();
  }
}
