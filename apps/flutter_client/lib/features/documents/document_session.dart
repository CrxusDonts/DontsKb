import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../platform/editor_view.dart';

Map<String, dynamic> _freezeMap(Map<dynamic, dynamic> value) =>
    Map.unmodifiable({
      for (final e in value.entries) e.key as String: _freeze(e.value),
    });

Object? _freeze(Object? value) => switch (value) {
  Map() => _freezeMap(value),
  List() => List<dynamic>.unmodifiable(value.map(_freeze)),
  _ => value,
};

bool _equal(Object? a, Object? b) {
  if (identical(a, b)) return true;
  if (a is Map && b is Map) {
    return a.length == b.length &&
        a.keys.every((k) => b.containsKey(k) && _equal(a[k], b[k]));
  }
  if (a is List && b is List) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (!_equal(a[i], b[i])) return false;
    }
    return true;
  }
  return a == b;
}

class DocumentSnapshot {
  DocumentSnapshot({required this.title, required Map<String, dynamic> content})
    : content = _freezeMap(content);

  DocumentSnapshot._(this.title, this.content);

  DocumentSnapshot updated({String? title, Map<String, dynamic>? editor}) =>
      DocumentSnapshot._(
        title ?? this.title,
        editor == null
            ? content
            : Map.unmodifiable({...content, 'editor': _freezeMap(editor)}),
      );
  final String title;
  final Map<String, dynamic> content;
  bool same(DocumentSnapshot other) =>
      title == other.title && _equal(content, other.content);
}

enum SaveStatus { saved, dirty, saving, conflict, unknown, error }

/// One in-flight whole-document write; an uncertain write is reconciled before retry.
class DocumentSession extends ChangeNotifier {
  DocumentSession(this.api, this.id, Map<String, dynamic> document)
    : revision = document['revision'] as int,
      current = DocumentSnapshot(
        title: document['title'] as String,
        content: Map<String, dynamic>.from(document['content'] as Map),
      ) {
    confirmed = current;
    if (current.content['schemaVersion'] != 4 ||
        current.content['editor'] is! Map) {
      throw const FormatException('不支持的正文版本');
    }
  }
  final ApiClient api;
  final String id;
  int revision;
  DocumentSnapshot current;
  late DocumentSnapshot confirmed;
  DocumentSnapshot? _openedBaseline;
  SaveStatus status = SaveStatus.saved;
  DocumentSnapshot? serverVersion;
  ({String operationId, DocumentSnapshot snapshot})? _conflictCopy;
  bool _creatingConflictCopy = false;
  DocumentSnapshot? _uncertain;
  int? _uncertainBase;
  Timer? _timer;
  Future<void>? _saving;
  Future<Map<String, dynamic>?> Function()? requestSnapshot;
  Future<EditorSnapshot?> Function()? requestDocumentSnapshot;
  bool composing = false;
  bool _disposed = false;
  bool _isConfirmed(DocumentSnapshot snapshot) =>
      snapshot.same(confirmed) ||
      (_openedBaseline != null && snapshot.same(_openedBaseline!));
  bool get dirty =>
      !_isConfirmed(current) ||
      _uncertain != null ||
      status == SaveStatus.conflict ||
      status == SaveStatus.saving;
  bool get hasPendingConflictCopy => _conflictCopy != null;
  void _notify() {
    if (!_disposed) notifyListeners();
  }

  /// Anchors the editor's initial serialized form while the document is still clean.
  void syncEditorBaseline({
    String? title,
    required Map<String, dynamic> editor,
  }) {
    if (_disposed ||
        dirty ||
        status != SaveStatus.saved ||
        _uncertain != null ||
        _saving != null) {
      return;
    }
    _openedBaseline = confirmed.updated(title: title, editor: editor);
  }

  void change({String? title, Map<String, dynamic>? editor}) {
    final next = current.updated(title: title, editor: editor);
    if ((next.same(current) || _isConfirmed(next)) && !dirty) return;
    current = next;
    if (status != SaveStatus.conflict &&
        status != SaveStatus.unknown &&
        status != SaveStatus.saving) {
      status = dirty ? SaveStatus.dirty : SaveStatus.saved;
    }
    _timer?.cancel();
    if (dirty &&
        !composing &&
        status != SaveStatus.conflict &&
        status != SaveStatus.unknown) {
      _timer = Timer(const Duration(milliseconds: 800), () {
        save();
      });
    }
    _notify();
  }

  void setComposing(bool value) {
    composing = value;
    if (!value &&
        dirty &&
        status != SaveStatus.conflict &&
        status != SaveStatus.unknown) {
      _timer?.cancel();
      _timer = Timer(const Duration(milliseconds: 800), () {
        save();
      });
    }
    _notify();
  }

  Future<void> save() async {
    _timer?.cancel();
    if (_saving != null) {
      await _saving;
      if (dirty &&
          status != SaveStatus.conflict &&
          status != SaveStatus.unknown &&
          status != SaveStatus.error &&
          !composing) {
        await save();
      }
      return;
    }
    if (composing || status == SaveStatus.conflict) return;
    final work = _saveLoop();
    _saving = work;
    try {
      await work;
    } finally {
      _saving = null;
    }
  }

  Future<void> _saveLoop() async {
    final alreadyDirty = _uncertain != null || !_isConfirmed(current);
    if (alreadyDirty) {
      status = SaveStatus.saving;
      _notify();
    }
    if (requestDocumentSnapshot != null) {
      EditorSnapshot? snapshot;
      try {
        snapshot = await requestDocumentSnapshot!();
      } catch (_) {
        snapshot = null;
      }
      if (snapshot == null) {
        status = SaveStatus.error;
        _notify();
        return;
      }
      current = current.updated(
        title: snapshot.title,
        editor: snapshot.content,
      );
    } else if (requestSnapshot != null) {
      Map<String, dynamic>? editor;
      try {
        editor = await requestSnapshot!();
      } catch (_) {
        editor = null;
      }
      if (editor == null) {
        status = SaveStatus.error;
        _notify();
        return;
      }
      current = current.updated(editor: editor);
    }
    if (_uncertain == null && _isConfirmed(current)) {
      if (status != SaveStatus.conflict && status != SaveStatus.unknown) {
        status = SaveStatus.saved;
        _notify();
      }
      return;
    }
    if (!alreadyDirty) {
      status = SaveStatus.saving;
      _notify();
    }
    if (_uncertain != null && !await _reconcile()) return;
    while (!_isConfirmed(current) && !composing) {
      final sent = current;
      final base = revision;
      status = SaveStatus.saving;
      _notify();
      try {
        final response = Map<String, dynamic>.from(
          await api.put(
            '/api/v1/documents/$id',
            data: {
              'baseRevision': base,
              'title': sent.title,
              'content': sent.content,
            },
          ) as Map,
        );
        revision = response['revision'] as int;
        confirmed = sent;
        _openedBaseline = null;
      } on ApiException catch (e) {
        if (e.statusCode == 409) {
          status = SaveStatus.conflict;
          await _loadServer();
          _notify();
          return;
        }
        if (e.statusCode != null &&
            e.statusCode! >= 400 &&
            e.statusCode! < 500 &&
            e.statusCode != 408 &&
            e.statusCode != 429) {
          status = SaveStatus.error;
          _notify();
          return;
        }
        _uncertain = sent;
        _uncertainBase = base;
        if (!await _reconcile()) return;
        // A confirmed unchanged base is safe to retry only on explicit user action.
        if (_uncertain != null) return;
      } catch (_) {
        _uncertain = sent;
        _uncertainBase = base;
        if (!await _reconcile()) return;
        if (_uncertain != null) return;
      }
    }
    status = _isConfirmed(current) ? SaveStatus.saved : SaveStatus.dirty;
    _notify();
  }

  Future<bool> _reconcile() async {
    final sent = _uncertain!;
    final base = _uncertainBase!;
    try {
      final doc = Map<String, dynamic>.from(
        await api.get('/api/v1/documents/$id') as Map,
      );
      final remote = DocumentSnapshot(
        title: doc['title'] as String,
        content: Map<String, dynamic>.from(doc['content'] as Map),
      );
      final rev = doc['revision'] as int;
      if (rev == base + 1 && remote.same(sent)) {
        revision = rev;
        confirmed = sent;
        _openedBaseline = null;
        _uncertain = null;
        _uncertainBase = null;
        return true;
      }
      if (rev == base) {
        _uncertain = null;
        _uncertainBase = null;
        status = SaveStatus.error;
        _notify();
        return false;
      }
      serverVersion = remote;
      status = SaveStatus.conflict;
      _notify();
      return false;
    } catch (_) {
      status = SaveStatus.unknown;
      _notify();
      return false;
    }
  }

  Future<void> _loadServer() async {
    try {
      final doc = Map<String, dynamic>.from(
        await api.get('/api/v1/documents/$id') as Map,
      );
      serverVersion = DocumentSnapshot(
        title: doc['title'] as String,
        content: Map<String, dynamic>.from(doc['content'] as Map),
      );
    } catch (_) {
      serverVersion = null;
    }
  }

  Future<DocumentSession> readLatest() async {
    final raw = await api.get('/api/v1/documents/$id');
    return DocumentSession(api, id, Map<String, dynamic>.from(raw as Map));
  }

  Future<({String id, bool includesCurrent})> createConflictCopy() async {
    if (_disposed || _creatingConflictCopy || status != SaveStatus.conflict) {
      throw StateError('当前没有可另存的冲突版本。');
    }
    final request = _conflictCopy ??= (
      operationId: const Uuid().v4(),
      snapshot: current,
    );
    _creatingConflictCopy = true;
    try {
      final title = request.snapshot.title.trim();
      final copyTitle = title.isEmpty
          ? '无标题 副本'
          : '${String.fromCharCodes(title.runes.take(197))} 副本';
      final response = await api.post(
        '/api/v1/documents',
        data: {
          'operationId': request.operationId,
          'title': copyTitle,
          'content': request.snapshot.content,
        },
      );
      if (response is! Map ||
          response['id'] is! String ||
          (response['id'] as String).isEmpty) {
        throw const FormatException('副本创建结果不完整。');
      }
      _conflictCopy = null;
      return (
        id: response['id'] as String,
        includesCurrent: request.snapshot.same(current),
      );
    } on ApiException catch (error) {
      final code = error.statusCode;
      if (code != null &&
          code >= 400 &&
          code < 500 &&
          code != 401 &&
          code != 408 &&
          code != 429) {
        _conflictCopy = null;
      }
      rethrow;
    } finally {
      _creatingConflictCopy = false;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    super.dispose();
  }
}
