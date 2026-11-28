import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/editor_view.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import '../agent/agent_workflow.dart';
import '../settings/shortcuts_settings.dart';
import '../settings/trash_settings.dart';
import '../settings/workspace_export_dialog.dart';
import 'all_documents_view.dart';
import 'document_attachments.dart';
import 'document_conflict_dialog.dart';
import 'document_history_dialog.dart';
import 'document_outline_panel.dart';
import 'document_reference.dart';
import 'document_reference_dialog.dart';
import 'document_session.dart';
import 'document_transfers.dart';
import 'document_tree_controller.dart';
import 'document_tree_move_dialog.dart';
import 'document_tree_sidebar.dart';
import 'document_ui_helpers.dart';
import 'workspace_home.dart';

enum DocumentWorkspaceCommand { create, importMarkdown, trash }

bool _containsAgentDiagram(Object? node, String blockId) {
  if (node is! Map) return false;
  final attrs = node['attrs'];
  if (attrs is Map && attrs['blockId'] == blockId) {
    return (node['type'] == 'diagram' &&
            attrs['sourceAssetId'] is String &&
            (attrs['sourceAssetId'] as String).isNotEmpty) ||
        (node['type'] == 'codeBlock' &&
            '${attrs['language']}'.toLowerCase() == 'mermaid');
  }
  final children = node['content'];
  return children is List &&
      children.any((child) => _containsAgentDiagram(child, blockId));
}

class DocumentsScreen extends StatefulWidget {
  const DocumentsScreen({
    super.key,
    required this.api,
    this.documentId,
    this.initialBlockId,
    this.hideSidebar = false,
    required this.onOpenDocument,
    this.onOpenDocumentBlock,
    required this.onOpenAgent,
    this.onAskAgentSelection,
    this.onAskAgentDiagram,
    this.sidebarHeader,
    this.sidebarFooter,
    this.onOpenBlog,
    this.onQuickCapture,
    this.onOpenCaptures,
    this.onOpenCapture,
    this.showAllDocuments = false,
    this.onShowAllDocuments,
    this.authenticatedScope,
  });
  final ApiClient api;
  final String? documentId;
  final String? initialBlockId;
  final bool hideSidebar;
  final void Function(String) onOpenDocument;
  final void Function(String documentId, String blockId)? onOpenDocumentBlock;
  final void Function(String) onOpenAgent;
  final void Function(String, AgentExcerpt)? onAskAgentSelection;
  final ValueChanged<ReplaceArticleDiagram>? onAskAgentDiagram;
  final Widget? sidebarHeader;
  final Widget? sidebarFooter;
  final ValueChanged<String>? onOpenBlog;
  final VoidCallback? onQuickCapture;
  final VoidCallback? onOpenCaptures;
  final bool showAllDocuments;
  final VoidCallback? onShowAllDocuments;
  final ValueChanged<String>? onOpenCapture;
  final Object? Function()? authenticatedScope;
  @override
  DocumentsScreenState createState() => DocumentsScreenState();
}

class DocumentsScreenState extends State<DocumentsScreen> {
  DocumentSession? session;
  final editorController = EditorController();
  final _moreMenuController = ShadPopoverController();
  bool favorite = false;
  bool _focusMode = false;
  bool _outlineOpen = false;
  late final DocumentTreeController _tree;
  late final _transfers = DocumentTransfers(
    canLeave: canLeave,
    refreshDocuments: refreshDocumentList,
    onOpenDocument: (id) => widget.onOpenDocument(id),
    onError: _showError,
  );
  String? error;
  bool loading = false;
  int generation = 0;
  final _createOperations =
      <({Object? account, String? parent, String title}), String>{};
  String? _focusCreatedDocument;
  bool _creating = false;
  late final _documentAttachments = DocumentAttachments(
    context: context,
    currentApi: () => widget.api,
    currentDocumentId: () => widget.documentId,
    onError: _showError,
  );

  Future<void> _attachments() async {
    final id = widget.documentId;
    if (id != null) await _documentAttachments.show(id);
  }

  bool _editingLocked = false;

  Future<void> runWorkspaceCommand(
    DocumentWorkspaceCommand command, {
    String title = '',
  }) => switch (command) {
    DocumentWorkspaceCommand.create => _create(initialTitle: title),
    DocumentWorkspaceCommand.importMarkdown => _importMarkdown(),
    DocumentWorkspaceCommand.trash => _trash(),
  };

  void toggleFocusMode() {
    if (session != null) {
      _moreMenuController.hide();
      setState(() => _focusMode = !_focusMode);
    }
  }

  bool get _canFindReplace =>
      session != null &&
      !session!.composing &&
      !_editingLocked &&
      editorController.isOpen &&
      !editorController.operationInProgress;

  Future<bool> openFindReplace() async =>
      mounted && _canFindReplace && await editorController.openFindReplace();

  @override
  void initState() {
    super.initState();
    _tree = DocumentTreeController(
      api: widget.api,
      authenticatedScope: widget.authenticatedScope,
      onError: (message) => setState(() => error = message),
      onMoveUnavailable: () =>
          showKbToast(context, '页面位置已变化，无法执行此次移动。', tone: KbStatusTone.warning),
    )..addListener(_treeChanged);
    _tree.refresh();
    _open();
  }

  @override
  void didUpdateWidget(covariant DocumentsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    _tree.updateSource(widget.api, widget.authenticatedScope);
    if (oldWidget.documentId != widget.documentId ||
        oldWidget.api != widget.api) {
      _focusMode = false;
      _moreMenuController.hide();
      _open();
    }
    if (oldWidget.api != widget.api) {
      _createOperations.clear();
      _tree.refresh();
    }
  }

  Future<void> refreshDocumentList() => _tree.refresh();

  void _treeChanged() => setState(() {});

  Future<void> _open() async {
    final token = ++generation;
    _editingLocked = false;
    session?.dispose();
    session = null;
    if (widget.documentId == null) {
      _focusCreatedDocument = null;
      if (mounted) setState(() => loading = false);
      return;
    }
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final doc = Map<String, dynamic>.from(
        await widget.api.get('/api/v1/documents/${widget.documentId}') as Map,
      );
      if (!mounted || token != generation) return;
      _installDocument(DocumentSession(widget.api, widget.documentId!, doc));
    } catch (e) {
      if (mounted && token == generation) {
        setState(() {
          loading = false;
          error = '打开文档失败：$e';
        });
      }
    }
  }

  void _installDocument(DocumentSession next) {
    session?.dispose();
    session = null;
    next.requestDocumentSnapshot = editorController.requestDocumentSnapshot;
    next.addListener(_changed);
    if (_focusCreatedDocument != null && _focusCreatedDocument != next.id) {
      _focusCreatedDocument = null;
    }
    if (!_tree.filtered) _tree.reveal(next.id);
    setState(() {
      session = next;
      loading = false;
      _editingLocked = false;
    });
    unawaited(_loadFavorite());
    unawaited(_recordVisit(next.id));
  }

  Future<void> _resolveConflict(DocumentSession current) async {
    if (_editingLocked || current.composing || current != session) return;
    final scope = widget.authenticatedScope?.call();
    bool isCurrent() =>
        mounted &&
        current == session &&
        (widget.authenticatedScope == null ||
            (scope != null && widget.authenticatedScope?.call() == scope));
    if (!isCurrent()) return;
    setState(() => _editingLocked = true);
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!mounted || !isCurrent()) return;
      if (snapshot == null) {
        showKbToast(context, '请等待正文编辑器或附件操作完成', tone: KbStatusTone.warning);
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      final resolution = await showKbDialog<DocumentConflictResolution>(
        context: context,
        barrierDismissible: false,
        builder: (_) =>
            DocumentConflictDialog(session: current, isCurrent: isCurrent),
      );
      final server = resolution?.server;
      if (!isCurrent()) {
        server?.dispose();
        return;
      }
      if (server != null) {
        _installDocument(server);
      } else if (resolution?.copy case final id?) {
        widget.onOpenDocument(id);
        unawaited(_tree.refresh());
      }
    } finally {
      if (mounted && current == session) await resumeEditing();
    }
  }

  Future<void> _recordVisit(String id) async {
    try {
      await widget.api.post('/api/v1/documents/$id/visit');
    } on Exception {
      // Recent activity is independent of the document edit.
    }
  }

  void _editorCompositionChanged(bool composing) {
    final current = session;
    if (current != null && current.composing != composing) {
      current.setComposing(composing);
    }
  }

  void _changed() {
    if (!mounted) return;
    final current = session;
    if (current != null && current.status == SaveStatus.saved) {
      _tree.confirmTitle(current.id, current.confirmed.title);
    }
    setState(() {});
  }

  Future<void> _loadFavorite() async {
    final id = widget.documentId;
    try {
      final nav = Map<String, dynamic>.from(
        await widget.api.get('/api/v1/navigation') as Map,
      );
      final favorites = nav['favorites'] as List;
      if (mounted && widget.documentId == id) {
        setState(() => favorite = favorites.any((item) => item['id'] == id));
      }
    } catch (_) {
      /* navigation remains usable without favorite state */
    }
  }

  Future<void> _toggleFavorite() async {
    try {
      await widget.api.put(
        '/api/v1/documents/${widget.documentId}/favorite',
        data: {'favorite': !favorite},
      );
      if (mounted) setState(() => favorite = !favorite);
    } catch (e) {
      if (mounted) setState(() => error = '更新收藏失败：$e');
    }
  }

  Future<void> _history() async {
    final current = session;
    final documentId = widget.documentId;
    if (current == null || documentId == null) return;
    EditorSnapshot? snapshot;
    try {
      snapshot = await editorController.requestDocumentSnapshot();
    } catch (_) {
      snapshot = null;
    }
    if (!mounted || session != current) return;
    await showKbDialog<void>(
      context: context,
      builder: (context) => DocumentHistoryDialog(
        api: widget.api,
        documentId: documentId,
        currentTitle: snapshot?.title ?? current.current.title,
        snapshotComplete: snapshot != null,
        currentContent:
            snapshot?.content ??
            Map<String, dynamic>.from(current.current.content['editor'] as Map),
        onRestore: _restoreVersion,
      ),
    );
  }

  Future<void> _restoreVersion(int target) async {
    final s = session;
    if (s == null || !await canLeave()) return;
    if (!mounted) return;
    final confirm = await showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '恢复历史版本？',
        width: 420,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            '修订 $target 将创建为新的当前修订。',
            style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.5),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('恢复'),
          ),
        ],
      ),
    );
    if (confirm != true || !await canLeave(keepLocked: true)) return;
    try {
      await widget.api.post(
        '/api/v1/documents/${widget.documentId}/versions/$target/restore',
        data: {'baseRevision': s.revision},
      );
      if (mounted) {
        Navigator.of(context).pop();
        await _open();
        await _tree.refresh();
      }
    } catch (e) {
      await _showError('恢复版本失败，请重新读取后核对', e);
    } finally {
      if (mounted && session == s) await resumeEditing();
    }
  }

  Future<void> _backlinks() async {
    try {
      final links = await widget.api.get(
        '/api/v1/documents/${widget.documentId}/backlinks',
      ) as List;
      if (!mounted) return;
      await showKbDialog<void>(
        context: context,
        builder: (context) {
          final kb = context.kb;
          return DocumentDialogFrame(
            title: '反向链接',
            subtitle: links.isEmpty ? null : '共 ${links.length} 篇页面引用了此页',
            width: 480,
            height: 380,
            body: links.isEmpty
                ? const KbEmptyState(
                    icon: LucideIcons.arrowLeftRight,
                    title: '暂无反向链接',
                    description: '其他页面引用此文档后，会显示在这里。',
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(12),
                    itemCount: links.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 6),
                    itemBuilder: (context, index) {
                      final item = links[index] as Map;
                      return Material(
                        color: kb.surface,
                        borderRadius: kb.borderRadiusCard,
                        child: Container(
                          decoration: BoxDecoration(
                            borderRadius: kb.borderRadiusCard,
                            boxShadow: kb.shadowCard,
                          ),
                          child: InkWell(
                            borderRadius: kb.borderRadiusCard,
                            hoverColor: kb.hover,
                            splashFactory: NoSplash.splashFactory,
                            onTap: () {
                              Navigator.pop(context);
                              _navigate(item['sourceDocumentId'] as String);
                            },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 10,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Icon(
                                        LucideIcons.fileText,
                                        size: 14,
                                        color: kb.fgMuted,
                                      ),
                                      const SizedBox(width: 7),
                                      Expanded(
                                        child: Text(
                                          '${item['sourceTitle'] ?? '无标题'}',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: kb.uiTextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  if ('${item['sourceExcerpt'] ?? ''}'
                                      .isNotEmpty) ...[
                                    const SizedBox(height: 4),
                                    Text(
                                      '${item['sourceExcerpt']}',
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
            actions: [
              ShadButton.outline(
                onPressed: () => Navigator.pop(context),
                child: const Text('关闭'),
              ),
            ],
          );
        },
      );
    } catch (e) {
      if (mounted) setState(() => error = '加载反向链接失败：$e');
    }
  }

  Future<void> _showError(String message, Object e) async {
    if (mounted) setState(() => error = '$message：$e');
  }

  Future<void> _exportMarkdown() async {
    final current = session;
    if (current == null) return;
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    bool isCurrent() => session == current && _isWorkspaceScope(api, account);
    try {
      await exportDocumentMarkdown(context, current, isCurrent: isCurrent);
    } catch (error) {
      if (isCurrent()) await _showError('导出失败', error);
    }
  }

  Future<void> _exportPage(DocumentSession current) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (session != current || !_isWorkspaceScope(api, account)) return;
    await showKbDialog<void>(
      context: context,
      builder: (context) => WorkspaceExportDialog(
        api: api,
        initialDocumentId: current.id,
        authenticatedScope: widget.authenticatedScope,
        beforeExport: (ids) async {
          if (!ids.contains(current.id)) return null;
          if (session != current || !_isWorkspaceScope(api, account)) {
            return '当前页面已切换，请重新打开导出。';
          }
          if (_documentAttachments.uploading ||
              _editingLocked ||
              current.composing ||
              editorController.operationInProgress) {
            return '请先完成输入或附件操作。';
          }
          await current.save();
          if (session != current ||
              !_isWorkspaceScope(api, account) ||
              current.dirty ||
              current.status != SaveStatus.saved) {
            return '当前页面尚未保存，请处理修改后重试。';
          }
          return null;
        },
      ),
    );
  }

  Future<void> _importHtml() => _importDocument(DocumentImportFormat.html);

  Future<void> _importMarkdown() =>
      _importDocument(DocumentImportFormat.markdown);

  Future<void> _importDocument(DocumentImportFormat format) {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    return _transfers.importDocument(
      context,
      api: api,
      account: account,
      format: format,
      isCurrent: () => _isWorkspaceScope(api, account),
    );
  }

  Future<void> _trashCurrent() async {
    final s = session;
    if (s == null || !await canLeave()) return;
    if (!mounted) return;
    final accept = await showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '移到回收站？',
        width: 420,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            '此操作只回收当前文档，直接子页面将移到根目录。',
            style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton.destructive(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('移到回收站'),
          ),
        ],
      ),
    );
    if (accept != true || !await canLeave(keepLocked: true)) return;
    try {
      await widget.api.post(
        '/api/v1/documents/${widget.documentId}/trash',
        data: {'baseRevision': s.revision},
      );
      s.dispose();
      session = null;
      await _tree.refresh();
      if (mounted) setState(() {});
    } catch (e) {
      await _showError('移到回收站失败，请刷新后核对', e);
    } finally {
      if (mounted && session == s) await resumeEditing();
    }
  }

  Future<void> _trash() => showKbDialog<void>(
    context: context,
    builder: (context) => DocumentDialogFrame(
      title: '回收站',
      width: 540,
      height: 460,
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: TrashSettings(
          api: widget.api,
          onRestored: (captures) {
            if (mounted && !captures) unawaited(_tree.refresh());
          },
        ),
      ),
      actions: [
        ShadButton.outline(
          onPressed: () => Navigator.pop(context),
          child: const Text('关闭'),
        ),
      ],
    ),
  );

  bool _isWorkspaceScope(ApiClient api, Object? account) =>
      mounted &&
      widget.api == api &&
      (widget.authenticatedScope == null ||
          (account != null && widget.authenticatedScope?.call() == account));

  Future<void> _move(String id) => _tree.chooseParent(
    id,
    (tree) => showDocumentTreeMoveDialog(context, tree, id),
  );

  Future<void> _copyPageLink(
    String id, {
    String? blockId,
    DocumentSession? linkedDocument,
  }) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    bool current() =>
        _isWorkspaceScope(api, account) &&
        (linkedDocument == null || linkedDocument == session);
    if (!current()) return;
    final label = blockId == null ? '页面链接' : '块链接';
    try {
      final origin = await api.readWebOrigin();
      if (!current()) return;
      final url = origin.replace(
        pathSegments: ['documents', id],
        queryParameters: blockId == null ? null : {'block': blockId},
      );
      await Clipboard.setData(ClipboardData(text: url.toString()));
      if (mounted && current()) {
        showKbToast(context, '$label已复制');
      }
    } catch (e) {
      if (current()) await _showError('无法复制$label', e);
    }
  }

  Future<void> _create({String? parentId, String initialTitle = ''}) async {
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    final previous = session;
    if (_creating ||
        !_isWorkspaceScope(api, account) ||
        !await canLeave(keepLocked: true)) {
      return;
    }
    if (!_isWorkspaceScope(api, account) || _creating) {
      if (mounted && session == previous && _editingLocked) {
        await resumeEditing();
      }
      return;
    }
    setState(() => _creating = true);
    final title = String.fromCharCodes(initialTitle.trim().runes.take(200));
    final key = (account: account, parent: parentId, title: title);
    final operationId = _createOperations.putIfAbsent(key, const Uuid().v4);
    try {
      final doc = Map<String, dynamic>.from(
        await api.post(
          '/api/v1/documents',
          data: {
            'operationId': operationId,
            'title': title,
            'parentId': ?parentId,
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': operationId},
                  },
                ],
              },
            },
          },
        ) as Map,
      );
      final id = doc['id'] as String;
      if (!_isWorkspaceScope(api, account)) return;
      _createOperations.remove(key);
      if (parentId != null) _tree.reveal(parentId, expand: true);
      if (_tree.search.text.isNotEmpty) _tree.search.clear();
      _focusCreatedDocument = id;
      widget.onOpenDocument(id);
      unawaited(_tree.refresh(reveal: parentId));
    } catch (e) {
      if (mounted && _isWorkspaceScope(api, account)) {
        final code = e is ApiException ? e.statusCode : null;
        final rejected =
            code != null &&
            code >= 400 &&
            code < 500 &&
            code != 401 &&
            code != 408 &&
            code != 429;
        if (rejected) _createOperations.remove(key);
        showKbToast(
          context,
          rejected ? '新建页面失败，请检查目标后重试。' : '新建结果未确认。再次选择同一位置可重试。',
          tone: KbStatusTone.danger,
        );
      }
    } finally {
      if (mounted) {
        setState(() => _creating = false);
        if (session == previous && _editingLocked) await resumeEditing();
      }
    }
  }

  Future<bool> prepareExternalWrite(String documentId) async {
    final current = session;
    if (current == null || widget.documentId != documentId) return true;
    if (_documentAttachments.uploading ||
        current.composing ||
        editorController.operationInProgress) {
      return false;
    }
    await current.save();
    if (!mounted || session != current) return false;
    if (!current.dirty && current.status == SaveStatus.saved) return true;
    showKbToast(context, '请先处理当前文档未保存的修改。', tone: KbStatusTone.warning);
    return false;
  }

  Future<AgentInsertResult> insertAgentAnswer(
    String documentId,
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) async {
    if (session?.id != documentId ||
        _editingLocked ||
        _documentAttachments.uploading) {
      return AgentInsertResult.unavailable;
    }
    return editorController.insertAgentAnswer(markdown, mode, excerpt);
  }

  Future<void> _askAgentDiagram(DocumentSession current, String blockId) async {
    if (_editingLocked ||
        session != current ||
        !await prepareExternalWrite(current.id)) {
      return;
    }
    if (!mounted || session != current) return;
    if (!_containsAgentDiagram(current.confirmed.content['editor'], blockId)) {
      showKbToast(context, '图表已变更，请重新选择。', tone: KbStatusTone.warning);
      return;
    }
    widget.onAskAgentDiagram?.call(
      ReplaceArticleDiagram(current.id, current.revision, blockId),
    );
  }

  Future<void> refreshAfterAgent(String documentId) async {
    if (!mounted ||
        widget.documentId != documentId ||
        _editingLocked ||
        session?.dirty != false) {
      return;
    }
    final current = session;
    if (current == null || current.composing) return;
    setState(() => _editingLocked = true);
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (!mounted ||
          widget.documentId != documentId ||
          session != current ||
          snapshot == null) {
        return;
      }
      current.change(title: snapshot.title, editor: snapshot.content);
      if (!current.dirty) await _open();
    } finally {
      if (mounted && session == current) await resumeEditing();
    }
  }

  /// Called by the workspace before changing route, closing the window or quitting.
  Future<void> resumeEditing() async {
    await editorController.resumeEditing();
    if (mounted) setState(() => _editingLocked = false);
  }

  Future<bool> canLeave({bool keepLocked = false}) async {
    if (_editingLocked) return false;
    if (_documentAttachments.uploading || _creating || _transfers.importing) {
      if (mounted) {
        showKbToast(context, '请等待当前操作完成', tone: KbStatusTone.warning);
      }
      return false;
    }
    final s = session;
    if (s == null) return true;
    if (s.composing) {
      if (mounted) {
        showKbToast(context, '请先完成输入法组合输入', tone: KbStatusTone.warning);
      }
      return false;
    }
    if (mounted) setState(() => _editingLocked = true);
    var leave = false;
    try {
      final snapshot = await editorController.requestDocumentSnapshot(
        freeze: true,
      );
      if (snapshot != null) {
        if (snapshot.dirty != false || s.dirty) {
          s.change(title: snapshot.title, editor: snapshot.content);
        }
      } else if (editorController.isOpen ||
          editorController.operationInProgress ||
          s.composing) {
        if (mounted) {
          showKbToast(context, '请等待正文编辑器或附件操作完成', tone: KbStatusTone.warning);
        }
        return false;
      }
      if (s.status == SaveStatus.saving) await s.save();
      if (!mounted) return false;
      if (!s.dirty && !s.composing) {
        leave = true;
        return true;
      }
      if (s.composing) {
        if (mounted) {
          showKbToast(context, '请先完成输入法组合输入', tone: KbStatusTone.warning);
        }
        return false;
      }
      final choice = await showKbDialog<String>(
        context: context,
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
      if (choice == 'discard') {
        leave = true;
        return true;
      }
      if (choice != 'save') return false;
      await s.save();
      leave = !s.dirty && s.status == SaveStatus.saved;
      return leave;
    } finally {
      if (!leave || !keepLocked) await resumeEditing();
    }
  }

  Future<void> _navigate(String id, {String? blockId}) async {
    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
    if (id == widget.documentId) {
      if (session == null) {
        await _open();
      } else if (blockId != null &&
          session?.composing == false &&
          !_editingLocked) {
        await editorController.focusBlock(blockId, highlight: true);
      }
      return;
    }
    if (!await canLeave(keepLocked: true) || !mounted) return;
    if (blockId != null && widget.onOpenDocumentBlock != null) {
      widget.onOpenDocumentBlock!(id, blockId);
    } else {
      widget.onOpenDocument(id);
    }
  }

  Future<void> _peekReference(String id, [String? block]) async {
    final api = widget.api;
    final scope = widget.authenticatedScope;
    final account = scope?.call();
    if (!_isWorkspaceScope(api, account) ||
        _editingLocked ||
        session?.composing == true ||
        ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    final target = await showKbDialog<DocumentReference>(
      context: context,
      builder: (_) => DocumentReferenceDialog(
        api: api,
        target: (documentId: id, blockId: block),
        pathFor: (id) => documentLocationLabel(_tree.nodes, id),
        authenticatedScope: scope == null
            ? null
            : () => _isWorkspaceScope(api, account) ? account : null,
      ),
    );
    if (target != null && _isWorkspaceScope(api, account)) {
      await _navigate(target.documentId, blockId: target.blockId);
    }
  }

  Widget _buildSaveStatusIndicator(DocumentSession s, {bool compact = false}) {
    final kb = context.kb;
    const labels = {
      SaveStatus.saved: '已保存',
      SaveStatus.dirty: '未保存',
      SaveStatus.saving: '保存中',
      SaveStatus.conflict: '版本冲突',
      SaveStatus.unknown: '保存结果未知',
      SaveStatus.error: '保存失败',
    };
    final label = labels[s.status]!;
    final tone = switch (s.status) {
      SaveStatus.saved => KbStatusTone.neutral,
      SaveStatus.dirty => KbStatusTone.warning,
      SaveStatus.saving => KbStatusTone.primary,
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusTone.danger,
    };
    final Widget indicator = switch (s.status) {
      SaveStatus.saved => Icon(
        LucideIcons.check,
        key: const ValueKey(SaveStatus.saved),
        size: 13,
        color: kb.fgFaint.withValues(alpha: 0.75),
      ),
      SaveStatus.dirty => KbBreathingDot(
        key: const ValueKey(SaveStatus.dirty),
        color: kb.fgFaint,
        size: 6,
        breathing: false,
      ),
      SaveStatus.saving => KbBreathingDot(
        key: const ValueKey(SaveStatus.saving),
        color: kb.accent,
        size: 6.5,
        breathing: true,
      ),
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.error => KbStatusPill(
        key: ValueKey(s.status),
        label: label,
        tone: tone,
        icon: null,
        showDot: true,
        breathing: false,
        padding: compact
            ? const EdgeInsets.symmetric(horizontal: 6, vertical: 2.5)
            : const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      ),
    };
    VoidCallback? onTap = switch (s.status) {
      SaveStatus.dirty || SaveStatus.error || SaveStatus.unknown => s.save,
      SaveStatus.conflict => () => _resolveConflict(s),
      _ => null,
    };
    final tooltip = switch (s.status) {
      SaveStatus.saved => '修改已保存到服务器',
      SaveStatus.dirty => '点击立即保存（⌘S）',
      SaveStatus.saving => '正在自动保存…',
      SaveStatus.conflict => '点击查看并解决冲突',
      _ => label,
    };

    return Semantics(
      container: true,
      excludeSemantics: true,
      label: '保存状态：$label',
      button: onTap != null,
      child: Tooltip(
        message: tooltip,
        child: MouseRegion(
          cursor: onTap != null
              ? SystemMouseCursors.click
              : SystemMouseCursors.basic,
          child: GestureDetector(
            onTap: onTap,
            child: AnimatedSwitcher(
              duration: KbMotion.fastOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: indicator,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildMoreMenu(
    DocumentSession s, {
    double buttonSize = 30,
    double iconSize = 16,
  }) {
    final kb = context.kb;
    void runAction(VoidCallback action) {
      _moreMenuController.hide();
      action();
    }

    return ShadPopover(
      controller: _moreMenuController,
      padding: const EdgeInsets.all(6),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(radius: kb.borderRadiusCard, width: 0),
      ),
      popover: (_) => SizedBox(
        width: 224,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            DocumentMenuItem(
              icon: LucideIcons.history,
              label: '历史版本',
              onPressed: () => runAction(_history),
            ),
            DocumentMenuItem(
              icon: LucideIcons.download,
              label: '导出此页',
              onPressed: () => runAction(() => _exportPage(s)),
            ),
            DocumentMenuItem(
              icon: LucideIcons.fileCode,
              label: '导出 Markdown',
              onPressed: () => runAction(_exportMarkdown),
            ),
            DocumentMenuItem(
              icon: LucideIcons.folderInput,
              label: '移动页面',
              onPressed: () => runAction(() => _move(s.id)),
            ),
            DocumentMenuItem(
              icon: LucideIcons.link2,
              label: '复制页面链接',
              onPressed: () => runAction(() => _copyPageLink(s.id)),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Divider(height: 1, thickness: 1, color: kb.line),
            ),
            DocumentMenuItem(
              icon: LucideIcons.search,
              label: '查找与替换',
              shortcut: '⌘F',
              enabled: _canFindReplace,
              onPressed: () => runAction(() {
                if (session == s) unawaited(openFindReplace());
              }),
            ),
            DocumentMenuItem(
              icon: LucideIcons.keyboard,
              label: '键盘快捷键',
              enabled: !s.composing,
              onPressed: () => runAction(() {
                if (session == s && !s.composing) {
                  unawaited(showKeyboardShortcuts(context));
                }
              }),
            ),
            DocumentMenuItem(
              icon: LucideIcons.paperclip,
              label: '文档附件',
              onPressed: () => runAction(_attachments),
            ),
            DocumentMenuItem(
              icon: LucideIcons.arrowLeftRight,
              label: '反向链接',
              onPressed: () => runAction(_backlinks),
            ),
            if (widget.onOpenBlog != null)
              DocumentMenuItem(
                icon: LucideIcons.globe,
                label: '发布到博客',
                onPressed: () => runAction(() async {
                  if (await canLeave(keepLocked: true) && mounted) {
                    widget.onOpenBlog?.call(widget.documentId!);
                  }
                }),
              ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Divider(height: 1, thickness: 1, color: kb.line),
            ),
            DocumentMenuItem(
              icon: LucideIcons.trash2,
              label: '移到回收站',
              danger: true,
              onPressed: () => runAction(_trashCurrent),
            ),
          ],
        ),
      ),
      child: DocumentIconButton(
        tooltip: '更多操作',
        icon: LucideIcons.ellipsis,
        size: buttonSize,
        iconSize: iconSize,
        onPressed: _moreMenuController.toggle,
      ),
    );
  }

  Widget _buildDocumentTopbar(
    DocumentSession s,
    List<Map<String, dynamic>> visibleAncestors,
  ) {
    final kb = context.kb;
    if (_focusMode) {
      return WindowDragArea(
        child: Container(
          height: kMacTitlebarHeight,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              const Spacer(),
              ShadButton.secondary(
                size: ShadButtonSize.sm,
                decoration: ShadDecoration(
                  shadows: kb.shadowCard,
                  border: ShadBorder.all(
                    radius: kb.borderRadiusControl,
                    width: 0,
                  ),
                ),
                onPressed: () => setState(() => _focusMode = false),
                leading: Icon(
                  LucideIcons.minimize2,
                  size: 13.5,
                  color: kb.fgMuted,
                ),
                child: const Text('退出专注'),
              ),
            ],
          ),
        ),
      );
    }

    return WindowDragArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final compact = constraints.maxWidth < 360;
          final horizontalPadding = compact ? 8.0 : 16.0;
          final beforeStatusGap = compact ? 4.0 : 12.0;
          final afterStatusGap = compact ? 4.0 : 8.0;
          final buttonGap = compact ? 0.0 : 2.0;
          final buttonSize = compact ? 26.0 : 30.0;
          final iconSize = compact ? 15.0 : 16.0;
          final shownAncestors = compact
              ? const <Map<String, dynamic>>[]
              : visibleAncestors;

          return Container(
            height: kMacTitlebarHeight,
            padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
            decoration: BoxDecoration(
              color: kb.paper,
              border: Border(
                bottom: BorderSide(color: kb.line.withValues(alpha: 0.55)),
              ),
            ),
            child: Row(
              children: [
                const WorkspaceMobileDrawerButton(),
                if (widget.hideSidebar &&
                    widget.sidebarHeader != null) ...const [
                  MacTrafficLightSpacer(),
                  SizedBox(width: 44),
                ],
                Expanded(
                  child: Row(
                    children: [
                      for (final ancestor in shownAncestors) ...[
                        Flexible(
                          child: Tooltip(
                            message: (ancestor['title'] as String).isEmpty
                                ? '无标题'
                                : ancestor['title'] as String,
                            child: InkWell(
                              borderRadius: kb.borderRadiusMenuItem,
                              hoverColor: kb.hover,
                              splashFactory: NoSplash.splashFactory,
                              onTap: () => _navigate(ancestor['id'] as String),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 4,
                                ),
                                child: Text(
                                  (ancestor['title'] as String).isEmpty
                                      ? '无标题'
                                      : ancestor['title'] as String,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 13,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 2),
                          child: Text(
                            '/',
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              color: kb.fgFaint,
                            ),
                          ),
                        ),
                      ],
                      Flexible(
                        child: Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: compact ? 2 : 4,
                          ),
                          child: Text(
                            s.current.title.isEmpty ? '无标题' : s.current.title,
                            key: const ValueKey('document-breadcrumb-title'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                SizedBox(width: beforeStatusGap),
                _buildSaveStatusIndicator(s, compact: compact),
                SizedBox(width: afterStatusGap),
                DocumentIconButton(
                  tooltip: '专注模式',
                  icon: LucideIcons.maximize2,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () {
                    _moreMenuController.hide();
                    setState(() => _focusMode = true);
                  },
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '页面目录',
                  icon: LucideIcons.listTree,
                  active: _outlineOpen,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () => setState(() => _outlineOpen = !_outlineOpen),
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '收藏',
                  icon: LucideIcons.star,
                  active: favorite,
                  activeColor: kb.warning,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: _toggleFavorite,
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                DocumentIconButton(
                  tooltip: '询问助手',
                  icon: LucideIcons.sparkles,
                  size: buttonSize,
                  iconSize: iconSize,
                  onPressed: () => widget.onOpenAgent(widget.documentId!),
                ),
                if (buttonGap > 0) SizedBox(width: buttonGap),
                _buildMoreMenu(s, buttonSize: buttonSize, iconSize: iconSize),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildInlineAlert({
    required String message,
    required bool destructive,
    required List<Widget> actions,
  }) {
    return KbBanner(
      message: message,
      tone: destructive ? KbStatusTone.danger : KbStatusTone.warning,
      trailing: actions.isEmpty
          ? null
          : Wrap(spacing: 6, runSpacing: 4, children: actions),
    );
  }

  Widget _buildDocumentLoadingSkeleton() {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(40, 48, 40, 48),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '正在载入文档标题与正文内容',
                  style: kb.serifTextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  '第一段正文内容正在加载中，请稍候片刻以便同步最新修订版本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第二段正文内容占位，保持温润纸感与安静阅读节奏。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第三段简短占位文本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    generation++;
    session?.dispose();
    _moreMenuController.dispose();
    _tree.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = session;
    final ancestors = documentAncestors(_tree.nodes, widget.documentId);
    final visibleAncestors = ancestors.length > 2
        ? ancestors.sublist(ancestors.length - 2)
        : ancestors;
    final kb = context.kb;

    final sidebarWidget = DocumentTreeSidebar(
      tree: _tree,
      selectedDocumentId: widget.documentId,
      creating: _creating,
      header: widget.sidebarHeader,
      footer: widget.sidebarFooter,
      onShowAllDocuments: widget.onShowAllDocuments,
      onOpen: _navigate,
      onCreate: (id) => _create(parentId: id),
      onMove: _move,
      onCopyLink: _copyPageLink,
      onImportMarkdown: _importMarkdown,
      onImportHtml: _importHtml,
      onTrash: _trash,
    );

    final compact = isCompactViewport(context);
    final bodyColumn = ColoredBox(
      key: const ValueKey('writing-canvas'),
      color: kb.paper,
      child: Column(
        children: [
          if (error != null)
            _buildInlineAlert(
              message: error!,
              destructive: true,
              actions: [
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () {
                    _tree.refresh();
                    if (session == null) _open();
                  },
                  child: const Text('重试'),
                ),
              ],
            ),
          if (loading)
            Expanded(child: _buildDocumentLoadingSkeleton())
          else if (widget.showAllDocuments && s == null)
            Expanded(
              child: AllDocumentsView(
                api: widget.api,
                tree: _tree.nodes,
                onOpenDocument: _navigate,
                onPeekDocument: _peekReference,
                onCreate: _create,
              ),
            )
          else if (s == null)
            Expanded(
              child: WorkspaceHome(
                api: widget.api,
                onCreate: _create,
                onImport: _importMarkdown,
                onImportHtml: _importHtml,
                onOpenDocument: _navigate,
                onQuickCapture: widget.onQuickCapture,
                onOpenCaptures: widget.onOpenCaptures,
                onShowAllDocuments: widget.onShowAllDocuments == null
                    ? null
                    : () {
                        WorkspaceMobileDrawerScope.maybeOf(context)
                            ?.closeDrawer();
                        widget.onShowAllDocuments!();
                      },
                onOpenCapture: widget.onOpenCapture,
              ),
            )
          else ...[
            _buildDocumentTopbar(s, visibleAncestors),
            if (s.status == SaveStatus.conflict ||
                s.status == SaveStatus.unknown ||
                s.status == SaveStatus.error)
              _buildInlineAlert(
                message: s.status == SaveStatus.conflict
                    ? '服务器版本已改变。当前修改仍保留在窗口中。${s.serverVersion == null ? '' : ' 服务器标题：${s.serverVersion!.title}'}'
                    : '当前修改仍保留。请检查连接后重试。',
                destructive: s.status != SaveStatus.unknown,
                actions: [
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    onPressed: () => Clipboard.setData(
                      ClipboardData(
                        text: jsonEncode({
                          'title': s.current.title,
                          'content': s.current.content,
                        }),
                      ),
                    ),
                    child: const Text('复制当前内容'),
                  ),
                  if (s.status != SaveStatus.conflict)
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: () => s.save(),
                      child: const Text('重试'),
                    ),
                  if (s.status == SaveStatus.conflict)
                    ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: () => _resolveConflict(s),
                      child: const Text('查看并解决冲突'),
                    ),
                ],
              ),
            Expanded(
              child: EditorView(
                key: ObjectKey(s),
                documentId: widget.documentId!,
                title: s.current.title,
                showTitle: true,
                controller: editorController,
                initialBlockId: widget.initialBlockId,
                content: Map<String, dynamic>.from(
                  s.current.content['editor'] as Map,
                ),
                onTitleChanged: (value) => s.change(title: value),
                onChanged: (value) => s.change(editor: value),
                onComposingChanged: _editorCompositionChanged,
                onOpenedBaseline: (baseline) => s.syncEditorBaseline(
                  title: baseline.title,
                  editor: baseline.content,
                ),
                onAvailabilityChanged: (available) {
                  if (available &&
                      session == s &&
                      _focusCreatedDocument == s.id) {
                    _focusCreatedDocument = null;
                    unawaited(editorController.focusTitle());
                  }
                },
                onSave: s.save,
                onAskAgent: widget.onAskAgentSelection == null
                    ? null
                    : (excerpt) => widget.onAskAgentSelection!(s.id, excerpt),
                onAskAgentDiagram: widget.onAskAgentDiagram == null
                    ? null
                    : (id) => _askAgentDiagram(s, id),
                onInternalLink: (id, block) => _navigate(id, blockId: block),
                onPeekInternalLink: _peekReference,
                referencePreviewApi: widget.api,
                onCopyBlockLink: (blockId) =>
                    _copyPageLink(s.id, blockId: blockId, linkedDocument: s),
                onOpenLink: (uri) =>
                    launchUrl(uri, mode: LaunchMode.externalApplication),
              ),
            ),
          ],
        ],
      ),
    );

    final mainContent = compact && _outlineOpen && !_focusMode && s != null
        ? Stack(
            key: const ValueKey('document-main'),
            fit: StackFit.expand,
            children: [
              bodyColumn,
              Positioned.fill(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => setState(() => _outlineOpen = false),
                  child: ColoredBox(color: kb.scrim),
                ),
              ),
              Positioned(
                top: 0,
                bottom: 0,
                right: 0,
                width: (MediaQuery.sizeOf(context).width * 0.82).clamp(
                  240.0,
                  296.0,
                ),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: kb.panel,
                    boxShadow: kb.shadowOverlay,
                  ),
                  child: DocumentOutlinePanel(
                    content: Map<String, dynamic>.from(
                      s.current.content['editor'] as Map,
                    ),
                    onOpen: (id) {
                      setState(() => _outlineOpen = false);
                      unawaited(editorController.focusBlock(id));
                    },
                    onClose: () => setState(() => _outlineOpen = false),
                  ),
                ),
              ),
            ],
          )
        : Row(
            key: const ValueKey('document-main'),
            children: [
              Expanded(child: bodyColumn),
              if (_outlineOpen && !_focusMode && s != null)
                SizedBox(
                  width: 280,
                  child: DocumentOutlinePanel(
                    content: Map<String, dynamic>.from(
                      s.current.content['editor'] as Map,
                    ),
                    onOpen: (id) => editorController.focusBlock(id),
                    onClose: () => setState(() => _outlineOpen = false),
                  ),
                ),
            ],
          );

    return EnsureDocumentShadTheme(
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(
            LogicalKeyboardKey.keyF,
            meta: true,
            shift: true,
          ): toggleFocusMode,
          const SingleActivator(LogicalKeyboardKey.keyS, meta: true): () {
            session?.save();
          },
        },
        child: widget.sidebarHeader != null
            ? WorkspaceSidebarFrame(
                hidden: _focusMode || widget.hideSidebar,
                sidebar: sidebarWidget,
                content: mainContent,
              )
            : Row(
                children: [
                  if (!_focusMode && !widget.hideSidebar)
                    SizedBox(width: 240, child: sidebarWidget),
                  Expanded(child: mainContent),
                ],
              ),
      ),
    );
  }
}
