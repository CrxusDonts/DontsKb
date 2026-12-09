import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../data/document_draft_store.dart';
import '../../platform/editor_view.dart';
import 'document_content.dart';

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
  DocumentSession(
    this.api,
    this.id,
    Map<String, dynamic> document, {
    DocumentDraftStore? draftStore,
    String? accountId,
    DocumentDraft? pendingLocalDraft,
    bool futureLocalDraftPreserved = false,
    DateTime Function()? clock,
  }) : revision = document['revision'] as int,
       current = DocumentSnapshot(
         title: document['title'] as String,
         content: Map<String, dynamic>.from(document['content'] as Map),
       ),
       _draftStore = draftStore,
       _accountId = accountId != null && accountId.isNotEmpty
           ? accountId
           : null,
       draftKey =
           draftStore != null && accountId != null && accountId.isNotEmpty
           ? (origin: api.origin, accountId: accountId, documentId: id)
           : null,
       // ignore: prefer_initializing_formals
       _futureLocalDraftPreserved = futureLocalDraftPreserved,
       _clock = clock ?? DateTime.now {
    confirmed = current;
    if (!isSupportedDocumentContent(current.content)) {
      throw const FormatException('不支持的正文版本');
    }
    if (pendingLocalDraft != null) {
      final candidate = DocumentSnapshot(
        title: pendingLocalDraft.title,
        content: pendingLocalDraft.content,
      );
      if (candidate.same(confirmed)) {
        unawaited(
          _clearDraftMatching(pendingLocalDraft.draftRevision, force: true),
        );
      } else {
        _pendingLocalDraft = pendingLocalDraft;
        _draftRevision = pendingLocalDraft.draftRevision;
      }
    }
  }
  final ApiClient api;
  final String id;
  final DocumentDraftStore? _draftStore;
  final String? _accountId;
  final DocumentDraftKey? draftKey;
  final DateTime Function() _clock;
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
  int? _uncertainDraftRevision;
  DocumentDraft? _pendingLocalDraft;
  bool _futureLocalDraftPreserved;
  int _draftRevision = 0;
  int _editorReloadVersion = 0;
  Future<void> _pendingDraftWrite = Future.value();
  Timer? _timer;
  Future<void>? _saving;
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
  DocumentDraft? get pendingLocalDraft => _pendingLocalDraft;
  bool get hasPendingLocalDraft => _pendingLocalDraft != null;
  bool get hasFutureLocalDraft => _futureLocalDraftPreserved;
  int get editorReloadVersion => _editorReloadVersion;
  void _notify() {
    if (!_disposed) notifyListeners();
  }

  /// Waits for all queued local draft storage operations to settle.
  Future<void> flushPendingDraft() => _pendingDraftWrite.catchError((_) {});

  /// Restores the detected unconfirmed local draft into the editor.
  /// When the server advanced beyond [DocumentDraft.baseRevision], enters conflict
  /// state so the newer server revision is never silently overwritten.
  void restorePendingLocalDraft() {
    final draft = _pendingLocalDraft;
    if (_disposed || draft == null) return;
    _pendingLocalDraft = null;
    _openedBaseline = null;
    _timer?.cancel();
    final server = confirmed;
    current = DocumentSnapshot(title: draft.title, content: draft.content);
    if (_draftRevision < draft.draftRevision) {
      _draftRevision = draft.draftRevision;
    }
    _editorReloadVersion++;
    if (draft.baseRevision != revision) {
      revision = draft.baseRevision;
      serverVersion = server;
      status = SaveStatus.conflict;
    } else {
      status = _isConfirmed(current) ? SaveStatus.saved : SaveStatus.dirty;
    }
    _notify();
  }

  /// Explicitly discards the unconfirmed local draft discovered when opening.
  Future<void> discardPendingLocalDraft() async {
    final draft = _pendingLocalDraft;
    if (_disposed || draft == null) return;
    _pendingLocalDraft = null;
    _notify();
    await _clearDraftMatching(draft.draftRevision, force: true);
  }

  /// Discards any persisted local draft for this document (e.g. explicit discard or trash).
  Future<void> discardLocalDraft() async {
    _pendingLocalDraft = null;
    await _deleteDraft();
  }

  Future<void> _persistDraft(
    DocumentSnapshot snapshot,
    int draftRevision, {
    required int baseRevision,
    bool force = false,
  }) {
    final store = _draftStore;
    final key = draftKey;
    if (store == null || key == null) return Future.value();
    final previous = _pendingDraftWrite;
    final next = previous.catchError((_) {}).then((_) async {
      if (!force && draftRevision < _draftRevision) return;
      try {
        await store.write(
          key,
          DocumentDraft(
            baseRevision: baseRevision,
            title: snapshot.title,
            content: snapshot.content,
            updatedAt: _clock(),
            draftRevision: draftRevision,
          ),
        );
      } on UnsupportedDocumentDraftVersionException {
        if (!_futureLocalDraftPreserved) {
          _futureLocalDraftPreserved = true;
          _notify();
        }
      } catch (_) {
        // Local draft I/O failures must not block server saves or editing.
      }
    });
    _pendingDraftWrite = next;
    return next;
  }

  Future<void> _clearDraftMatching(
    int expectedDraftRevision, {
    bool force = false,
  }) {
    final store = _draftStore;
    final key = draftKey;
    if (store == null || key == null || expectedDraftRevision < 1) {
      return Future.value();
    }
    final previous = _pendingDraftWrite;
    final next = previous.catchError((_) {}).then((_) async {
      if (!force &&
          (_draftRevision != expectedDraftRevision || !_isConfirmed(current))) {
        return;
      }
      try {
        await store.deleteIfMatching(key, draftRevision: expectedDraftRevision);
      } catch (_) {
        // Ignore transient local draft cleanup errors.
      }
    });
    _pendingDraftWrite = next;
    return next;
  }

  Future<void> _deleteDraft() {
    final store = _draftStore;
    final key = draftKey;
    if (store == null || key == null) return Future.value();
    final previous = _pendingDraftWrite;
    final next = previous.catchError((_) {}).then((_) async {
      try {
        await store.delete(key);
      } catch (_) {
        // Ignore transient local draft deletion errors.
      }
    });
    _pendingDraftWrite = next;
    return next;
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
    _pendingLocalDraft = null;
    if (!_isConfirmed(next)) {
      final draftRev = ++_draftRevision;
      unawaited(_persistDraft(next, draftRev, baseRevision: revision));
    } else if (_uncertain == null &&
        status != SaveStatus.saving &&
        status != SaveStatus.conflict) {
      final currentDraftRev = _draftRevision;
      if (currentDraftRev > 0) {
        unawaited(_clearDraftMatching(currentDraftRev));
      }
    }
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
      final snapped = current.updated(
        title: snapshot.title,
        editor: snapshot.content,
      );
      if (!snapped.same(current)) {
        current = snapped;
        _pendingLocalDraft = null;
        _draftRevision++;
      }
    }
    if (_uncertain == null && _isConfirmed(current)) {
      if (_draftRevision > 0) {
        await _clearDraftMatching(_draftRevision);
      }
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
      if (_draftRevision < 1) {
        _draftRevision = 1;
      }
      final sentDraftRevision = _draftRevision;
      status = SaveStatus.saving;
      _notify();
      // Always persist the local draft before transmitting PUT.
      await _persistDraft(
        sent,
        sentDraftRevision,
        baseRevision: base,
        force: true,
      );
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
        if (_draftRevision == sentDraftRevision && _isConfirmed(current)) {
          await _clearDraftMatching(sentDraftRevision);
        }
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
        _uncertainDraftRevision = sentDraftRevision;
        if (!await _reconcile()) return;
        // A confirmed unchanged base is safe to retry only on explicit user action.
        if (_uncertain != null) return;
      } catch (_) {
        _uncertain = sent;
        _uncertainBase = base;
        _uncertainDraftRevision = sentDraftRevision;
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
    final uncertainDraftRev = _uncertainDraftRevision;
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
        _uncertainDraftRevision = null;
        if (uncertainDraftRev != null &&
            _draftRevision == uncertainDraftRev &&
            _isConfirmed(current)) {
          await _clearDraftMatching(uncertainDraftRev);
        }
        return true;
      }
      if (rev == base) {
        _uncertain = null;
        _uncertainBase = null;
        _uncertainDraftRevision = null;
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
    return DocumentSession(
      api,
      id,
      Map<String, dynamic>.from(raw as Map),
      draftStore: _draftStore,
      accountId: _accountId,
      clock: _clock,
    );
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
