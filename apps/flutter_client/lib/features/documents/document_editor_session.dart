// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../data/document_draft_store.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import 'document_conflict_dialog.dart';
import 'document_session.dart';
import 'document_ui_helpers.dart';

/// Coordinates the active document session and the editor's freeze/resume cycle.
class DocumentEditorSession extends ChangeNotifier {
  DocumentEditorSession({
    required this._context,
    required this._source,
    required this._authenticatedScope,
    required this._attachmentUploading,
    required this._pageOperationPending,
    required this._onOpenError,
    required this._onInstalled,
    required this._onSavedTitle,
    required this._onOpenConflictCopy,
    DocumentDraftStore? draftStore,
    bool enableLocalDrafts = false,
  }) : _draftStore =
           draftStore ??
           (enableLocalDrafts ? const LocalDocumentDraftStore() : null);

  final BuildContext Function() _context;
  final ({ApiClient api, String? documentId}) Function() _source;
  final Object? Function() _authenticatedScope;
  final bool Function() _attachmentUploading, _pageOperationPending;
  final ValueChanged<String?> _onOpenError;
  final ValueChanged<DocumentSession> _onInstalled;
  final void Function(String documentId, String title) _onSavedTitle;
  final ValueChanged<String> _onOpenConflictCopy;
  final DocumentDraftStore? _draftStore;

  final editorController = EditorController();
  DocumentSession? _session;
  bool _loading = false, _editingLocked = false, _disposed = false;
  int _generation = 0;

  DocumentSession? get session => _session;
  bool get loading => _loading;
  bool get editingLocked => _editingLocked;

  String? _accountId() {
    final scope = _authenticatedScope();
    return scope is String && scope.isNotEmpty ? scope : null;
  }

  Future<void> open() async {
    if (_disposed) return;
    final token = ++_generation;
    final (:api, :documentId) = _source();
    final accountId = _accountId();
    _session?.dispose();
    _session = null;
    _editingLocked = false;
    _loading = documentId != null;
    if (documentId != null) _onOpenError(null);
    notifyListeners();
    if (documentId == null) return;
    try {
      final document = Map<String, dynamic>.from(
        await api.get('/api/v1/documents/$documentId') as Map,
      );
      if (_disposed || token != _generation) return;
      DocumentDraft? pendingDraft;
      var futureDraftPreserved = false;
      if (_draftStore != null && accountId != null) {
        try {
          pendingDraft = await _draftStore.read((
            origin: api.origin,
            accountId: accountId,
            documentId: documentId,
          ));
        } on UnsupportedDocumentDraftVersionException {
          futureDraftPreserved = true;
        } catch (_) {
          pendingDraft = null;
        }
      }
      if (_disposed || token != _generation) return;
      _install(
        DocumentSession(
          api,
          documentId,
          document,
          draftStore: _draftStore,
          accountId: accountId,
          pendingLocalDraft: pendingDraft,
          futureLocalDraftPreserved: futureDraftPreserved,
        ),
      );
    } catch (failure) {
      if (_disposed || token != _generation) return;
      _loading = false;
      _onOpenError('打开文档失败：$failure');
      notifyListeners();
    }
  }

  void _install(DocumentSession next) {
    _session?.dispose();
    next.requestDocumentSnapshot = editorController.requestDocumentSnapshot;
    next.addListener(_sessionChanged);
    _session = next;
    _loading = false;
    _editingLocked = false;
    _onInstalled(next);
    notifyListeners();
  }

  void clear(DocumentSession expected) {
    if (_disposed || _session != expected) return;
    expected.dispose();
    _session = null;
    _editingLocked = false;
    notifyListeners();
  }

  void compositionChanged(bool composing) {
    final current = _session;
    if (current != null && current.composing != composing) {
      current.setComposing(composing);
    }
  }

  void _sessionChanged() {
    final current = _session;
    if (current != null && current.status == SaveStatus.saved) {
      _onSavedTitle(current.id, current.confirmed.title);
    }
    notifyListeners();
  }

  void _lock() {
    _editingLocked = true;
    notifyListeners();
  }

  Future<void> resumeEditing() async {
    final current = _session;
    await editorController.resumeEditing();
    if (_disposed || _session != current) return;
    _editingLocked = false;
    notifyListeners();
  }

  void _warn(String message) {
    showKbToast(_context(), message, tone: KbStatusTone.warning);
  }

  Future<DocumentConflictResolution?> _confirmConflict(
    DocumentSession current,
    bool Function() isCurrent,
  ) => showKbDialog<DocumentConflictResolution>(
    context: _context(),
    barrierDismissible: false,
    containsPlatformView: true,
    builder: (_) =>
        DocumentConflictDialog(session: current, isCurrent: isCurrent),
  );

  Future<void> resolveConflict(DocumentSession current) async {
    if (_editingLocked || current.composing || current != session) return;
    final scope = _authenticatedScope();
    bool isCurrent() =>
        !_disposed &&
        current == session &&
        scope != null &&
        _authenticatedScope() == scope;
    if (!isCurrent()) return;
    _lock();
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!isCurrent()) return;
      if (snapshot == null) {
        _warn('请等待正文编辑器或附件操作完成');
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      final resolution = await _confirmConflict(current, isCurrent);
      final server = resolution?.server;
      if (!isCurrent()) {
        server?.dispose();
        return;
      }
      if (server != null) {
        await current.discardLocalDraft();
        if (!isCurrent()) {
          server.dispose();
          return;
        }
        _install(server);
      } else if (resolution?.copy case final id?) {
        _onOpenConflictCopy(id);
      }
    } finally {
      if (!_disposed && session == current) await resumeEditing();
    }
  }

  Future<bool> prepareExternalWrite(String documentId) async {
    final current = session;
    if (current == null || _source().documentId != documentId) return true;
    if (_attachmentUploading() ||
        current.composing ||
        editorController.operationInProgress) {
      return false;
    }
    await current.save();
    if (_disposed || session != current) return false;
    if (!current.dirty && current.status == SaveStatus.saved) return true;
    _warn('请先处理当前文档未保存的修改。');
    return false;
  }

  Future<String?> prepareExport(
    DocumentSession current, {
    required bool Function() isCurrent,
  }) async {
    if (session != current || !isCurrent()) {
      return '当前页面已切换，请重新打开导出。';
    }
    if (_attachmentUploading() ||
        editingLocked ||
        current.composing ||
        editorController.operationInProgress) {
      return '请先完成输入或附件操作。';
    }
    await current.save();
    if (session != current ||
        !isCurrent() ||
        current.dirty ||
        current.status != SaveStatus.saved) {
      return '当前页面尚未保存，请处理修改后重试。';
    }
    return null;
  }

  Future<AgentInsertResult> insertAgentAnswer(
    String documentId,
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) async {
    if (session?.id != documentId || _editingLocked || _attachmentUploading()) {
      return AgentInsertResult.unavailable;
    }
    return editorController.insertAgentAnswer(markdown, mode, excerpt);
  }

  Future<void> refreshAfterAgent(String documentId) async {
    if (_disposed ||
        _source().documentId != documentId ||
        _editingLocked ||
        session?.dirty != false) {
      return;
    }
    final current = session;
    if (current == null || current.composing) return;
    _lock();
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (_disposed ||
          _source().documentId != documentId ||
          session != current ||
          snapshot == null) {
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      if (!current.dirty) await open();
    } finally {
      if (!_disposed && session == current) await resumeEditing();
    }
  }

  Future<bool> canLeave({bool keepLocked = false}) async {
    if (_disposed || _editingLocked) return false;
    if (_pageOperationPending()) {
      _warn('请等待当前操作完成');
      return false;
    }
    final s = session;
    if (s == null) return true;
    if (s.composing) {
      _warn('请先完成输入法组合输入');
      return false;
    }
    bool current() => !_disposed && session == s;
    _lock();
    var leave = false;
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!current()) return false;
      if (snapshot != null) {
        if (snapshot.dirty != false || s.dirty) {
          s.change(title: snapshot.title, editor: snapshot.content);
        }
      } else if (editorController.isOpen ||
          editorController.operationInProgress ||
          s.composing) {
        _warn('请等待正文编辑器或附件操作完成');
        return false;
      }
      if (s.status == SaveStatus.saving) await s.save();
      if (!current()) return false;
      if (!s.dirty && !s.composing) {
        leave = true;
        return true;
      }
      if (s.composing) {
        _warn('请先完成输入法组合输入');
        return false;
      }
      final choice = await _confirmDeparture();
      if (!current()) return false;
      if (choice == 'discard') {
        await s.discardLocalDraft();
        leave = true;
        return true;
      }
      if (choice != 'save') return false;
      await s.save();
      leave = current() && !s.dirty && s.status == SaveStatus.saved;
      return leave;
    } finally {
      if (!_disposed && session == s && (!leave || !keepLocked)) {
        await resumeEditing();
      }
    }
  }

  Future<String?> _confirmDeparture() => showKbDialog<String>(
    context: _context(),
    builder: (context) => DocumentDialogFrame(
      title: '文档尚未保存',
      width: 440,
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Text(
          '保存后继续，或放弃当前窗口中的修改。',
          style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
        ),
      ),
      actions: [
        ShadButton.outline(
          onPressed: () => Navigator.pop(context, 'cancel'),
          child: const Text('返回编辑'),
        ),
        ShadButton.ghost(
          onPressed: () => Navigator.pop(context, 'discard'),
          child: const Text('放弃修改'),
        ),
        ShadButton(
          onPressed: () => Navigator.pop(context, 'save'),
          child: const Text('保存并继续'),
        ),
      ],
    ),
  );

  @override
  void dispose() {
    _disposed = true;
    _session?.dispose();
    super.dispose();
  }
}
