import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import '../../data/document_draft_store.dart';
import '../../data/document_snapshot.dart';
import '../../platform/editor_view.dart';
import 'document_content.dart';

enum SaveStatus { saved, dirty, saving, conflict, unknown, draftError, error }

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
    _storedDraft = pendingLocalDraft;
    if (pendingLocalDraft != null) {
      if (pendingLocalDraft.snapshot.same(confirmed)) {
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
  DocumentDraft? _storedDraft;
  bool _draftChangedElsewhere = false;
  bool get draftChangedElsewhere => _draftChangedElsewhere;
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
    current = draft.snapshot;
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

  /// Discards only the draft this session has read or successfully persisted.
  Future<void> discardLocalDraft() async {
    _pendingLocalDraft = null;
    await _clearDraftMatching(null, force: true);
  }

  Future<bool> _persistDraft(
    DocumentSnapshot snapshot,
    int draftRevision, {
    required int baseRevision,
    bool force = false,
  }) {
    final store = _draftStore;
    final key = draftKey;
    if (store == null) return Future.value(true);
    if (key == null) return Future.value(false);
    final next = _pendingDraftWrite.then((_) async {
      if (!force && draftRevision < _draftRevision) return false;
      try {
        final previous = _storedDraft;
        final draft =
            previous != null &&
                previous.draftRevision == draftRevision &&
                previous.baseRevision == baseRevision &&
                identical(previous.snapshot, snapshot)
            ? previous
            : DocumentDraft.fromSnapshot(
                baseRevision: baseRevision,
                snapshot: snapshot,
                updatedAt: _clock(),
                draftRevision: draftRevision,
              );
        final written = await store.write(key, draft, expected: previous);
        _draftChangedElsewhere = !written;
        if (written) _storedDraft = draft;
        return written;
      } on UnsupportedDocumentDraftVersionException {
        if (!_futureLocalDraftPreserved) {
          _futureLocalDraftPreserved = true;
          _notify();
        }
        return false;
      } catch (_) {
        return false;
      }
    });
    _pendingDraftWrite = next;
    return next;
  }

  Future<void> _clearDraftMatching(
    int? expectedDraftRevision, {
    bool force = false,
  }) {
    final store = _draftStore;
    final key = draftKey;
    if (store == null || key == null) {
      return Future.value();
    }
    final previous = _pendingDraftWrite;
    final next = previous.catchError((_) {}).then((_) async {
      if (!force &&
          (_draftRevision != expectedDraftRevision || !_isConfirmed(current))) {
        return;
      }
      final expected = _storedDraft;
      if (expected == null ||
          (expectedDraftRevision != null &&
              expectedDraftRevision != expected.draftRevision)) {
        return;
      }
      try {
        await store.deleteIfMatching(key, expected: expected);
        _storedDraft = null;
      } catch (_) {
        // Ignore transient local draft cleanup errors.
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
    if (hasPendingLocalDraft) return;
    final next = current.updated(title: title, editor: editor);
    if ((next.same(current) || _isConfirmed(next)) && !dirty) return;
    current = next;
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
    if (hasPendingLocalDraft) return;
    _timer?.cancel();
    if (_saving != null) {
      await _saving;
      if (dirty &&
          status != SaveStatus.conflict &&
          status != SaveStatus.unknown &&
          status != SaveStatus.error &&
          status != SaveStatus.draftError &&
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
      final persisted = await _persistDraft(
        sent,
        sentDraftRevision,
        baseRevision: base,
        force: true,
      );
      if (!persisted) {
        if (_draftRevision != sentDraftRevision) continue;
        status = SaveStatus.draftError;
        _notify();
        return;
      }
      if (composing) break;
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
