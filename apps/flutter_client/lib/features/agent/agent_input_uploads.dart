import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

enum AgentUploadStatus { ready, uploading, failed, complete }

typedef AgentUpload = Future<Map<String, dynamic>> Function({
  required String filename,
  required String mimeType,
  required Uint8List bytes,
  required String operationId,
});

class AgentInputUpload extends ChangeNotifier {
  AgentInputUpload(this.id, this.filename, this.mimeType, this.bytes);
  final String id, filename, mimeType;
  final Uint8List bytes;
  AgentUploadStatus status = AgentUploadStatus.ready;
  void changed() => notifyListeners();
  String? assetId, error;
}

class AgentInputUploads extends ChangeNotifier {
  AgentInputUploads({required this.upload});
  final AgentUpload upload;
  final _entries = <AgentInputUpload>[];
  bool _disposed = false;
  List<AgentInputUpload> get entries => List.unmodifiable(_entries);
  bool get hasUnfinished =>
      _entries.any((e) => e.status != AgentUploadStatus.complete);
  List<String> get assetIds =>
      _entries.map((e) => e.assetId).whereType<String>().toList();
  String add(String filename, String mimeType, Uint8List bytes) {
    if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
      throw ArgumentError('请选择不超过 6 MiB 的非空附件。');
    }
    if (_entries.length >= 5) throw StateError('单次任务最多附加 5 个本地文件。');
    final entry = AgentInputUpload(
      const Uuid().v4(),
      filename,
      mimeType,
      Uint8List.fromList(bytes),
    );
    entry.addListener(_changed);
    _entries.add(entry);
    notifyListeners();
    return entry.id;
  }

  Future<void> start(String id) async {
    final matches = _entries.where((e) => e.id == id);
    if (matches.isEmpty) return;
    final entry = matches.first;
    if (entry.status != AgentUploadStatus.ready &&
        entry.status != AgentUploadStatus.failed) {
      return;
    }
    entry.status = AgentUploadStatus.uploading;
    entry.error = null;
    entry.changed();
    try {
      final asset = await upload(
        filename: entry.filename,
        mimeType: entry.mimeType,
        bytes: entry.bytes,
        operationId: entry.id,
      );
      if (asset['id'] is! String || (asset['id'] as String).isEmpty) {
        throw StateError('服务器未返回附件 ID。');
      }
      entry.assetId = asset['id'] as String;
      entry.status = AgentUploadStatus.complete;
    } catch (e) {
      entry.error = '$e';
      entry.status = AgentUploadStatus.failed;
    }
    entry.changed();
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  void selectDraft(List<AgentInputUpload> entries) {
    for (final entry in _entries) {
      entry.removeListener(_changed);
    }
    for (final entry in entries) {
      entry.addListener(_changed);
    }
    _entries
      ..clear()
      ..addAll(entries);
    if (!_disposed) notifyListeners();
  }

  void remove(String id) {
    selectDraft(_entries.where((entry) => entry.id != id).toList());
  }

  void restoreCompleted(List<AgentInputUpload> entries) {
    for (final entry in entries) {
      if (_entries.length >= 5 ||
          _entries.any((existing) => existing.id == entry.id)) {
        break;
      }
      if (entry.status == AgentUploadStatus.complete) {
        entry.addListener(_changed);
        _entries.add(entry);
      }
    }
    if (!_disposed) notifyListeners();
  }

  void consume(List<AgentInputUpload> sent) {
    selectDraft(_entries.where((entry) => !sent.contains(entry)).toList());
  }

  void clear() {
    selectDraft(const []);
  }

  @override
  void dispose() {
    _disposed = true;
    selectDraft(const []);
    super.dispose();
  }
}
