import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_conversation_draft.dart';
import 'agent_protocol.dart';
import 'agent_workspace_data.dart';

enum AgentWorkspaceArticleAction { create, insert }

typedef AgentWorkspaceArticleRequest = ({
  AgentWorkspaceArticleAction action,
  AgentWorkspaceArticleSource source,
});

AgentWorkspaceArticleRequest? workspaceArticleRequest(
  AgentWorkspaceArticleAction action,
  AgentWorkspaceArticleSource source,
  Object? goalRevision,
  AgentWorkspaceData? workspace,
) {
  if (workspace == null ||
      workspace.task['id'] != source.taskId ||
      workspace.task['goalRevision'] != goalRevision ||
      !workspace.outputs.any(
        (output) => workspaceArticleSource(workspace.task, output) == source,
      )) {
    return null;
  }
  return (action: action, source: source);
}

/// Stages a workbench output and an optional article revision in the composer.
class AgentWorkspaceArticleFlow extends ChangeNotifier {
  AgentWorkspaceArticleFlow({
    required this._api,
    required this._draft,
    required this._composerBlocked,
    required this._isScopeCurrent,
    required this._chooseDocument,
    required this._onNotice,
    required this._onStaged,
  });

  final ApiClient _api;
  final AgentConversationDraft _draft;
  final bool Function() _composerBlocked;
  final bool Function(String, Object?) _isScopeCurrent;
  final Future<Map<String, dynamic>?> Function() _chooseDocument;
  final ValueChanged<String> _onNotice;
  final VoidCallback _onStaged;

  bool _disposed = false;
  bool _selectingDocument = false;
  bool _submitting = false;
  bool get selectingDocument => _selectingDocument;
  bool get submitting => _submitting;
  bool get canUseOutput =>
      !_selectingDocument &&
      !_submitting &&
      _draft.workflow == null &&
      !_composerBlocked();

  Future<bool> stage(
    AgentWorkspaceArticleRequest request, {
    required String? conversation,
    required Object? owner,
    String? openDocumentId,
    Future<bool> Function()? saveOpenDocument,
    bool autoSubmitIfEmpty = false,
    bool bypassApproval = false,
    Future<void> Function()? onAutoSubmit,
  }) async {
    if (conversation == null) return false;
    bool current() => !_disposed && _isScopeCurrent(conversation, owner);

    if (!current()) return false;
    if (!canUseOutput) {
      _onNotice('请先完成当前输入或发送，再将产物用于文章。');
      return false;
    }
    if (_draft.target != null) {
      _onNotice('请先移除修改目标，再将产物用于文章。');
      return false;
    }

    final hadText = _draft.input.text.trim().isNotEmpty;
    var target = const AgentDocumentDraft.create();
    String? title;
    if (request.action == AgentWorkspaceArticleAction.insert) {
      final document = await _pickTargetDocument(
        current,
        openDocumentId,
        saveOpenDocument,
      );
      if (document == null || !current()) return false;
      target = AgentDocumentDraft.insert(document.id, document.revision);
      title = document.title;
    }
    _draft.article = (
      source: request.source,
      target: target,
      documentTitle: title,
      conversation: conversation,
      owner: owner,
    );
    notifyListeners();
    _onStaged();
    if (autoSubmitIfEmpty && onAutoSubmit != null) {
      if (!hadText) {
        _submitting = true;
        notifyListeners();
        try {
          _onNotice(
            request.action == AgentWorkspaceArticleAction.create
                ? (bypassApproval ? '已开始自动生成新文章…' : '已开始生成新文章…')
                : (bypassApproval
                      ? '已开始自动写入《${title ?? '目标文章'}》…'
                      : '已开始整理写入《${title ?? '目标文章'}》…'),
          );
          await onAutoSubmit();
        } finally {
          _submitting = false;
          if (!_disposed) notifyListeners();
        }
      } else {
        _onNotice('已附带《${request.source.fileName}》，确认补充要求后点击发送。');
      }
    }
    return true;
  }

  Future<({String id, String title, int revision})?> _pickTargetDocument(
    bool Function() current,
    String? openDocumentId,
    Future<bool> Function()? saveOpenDocument,
  ) async {
    _selectingDocument = true;
    notifyListeners();
    try {
      final chosen = await _chooseDocument();
      final id = chosen?['id'];
      if (id is! String || id.isEmpty || !current()) return null;
      if (id == openDocumentId && saveOpenDocument != null) {
        if (!await saveOpenDocument() || !current()) return null;
      }
      final detail = agentMap(
        await _api.get('/api/v1/documents/${Uri.encodeComponent(id)}'),
      );
      if (!current()) return null;
      if (detail
          case {
            'id': final String actualId,
            'title': final String title,
            'revision': final int revision,
          }
          when actualId == id && revision > 0) {
        return (
          id: id,
          title: title.trim().isEmpty ? '未命名' : title,
          revision: revision,
        );
      }
      _onNotice('未能读取目标文章的当前版本，请重新选择。');
    } catch (error) {
      if (current()) _onNotice('无法读取目标文章：$error');
    } finally {
      _selectingDocument = false;
      if (!_disposed) notifyListeners();
    }
    return null;
  }

  void removeSource() {
    _draft.article = null;
    notifyListeners();
  }

  void removeTarget(String? conversation, Object? owner) {
    final article = _draft.articleFor(conversation, owner);
    if (article == null) return;
    _draft.article = (
      source: article.source,
      target: null,
      documentTitle: null,
      conversation: article.conversation,
      owner: article.owner,
    );
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
