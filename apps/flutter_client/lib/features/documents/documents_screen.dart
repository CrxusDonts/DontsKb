import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_navigation.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import '../agent/agent_workflow.dart';
import '../settings/shortcuts_settings.dart';
import '../settings/trash_settings.dart';
import '../settings/workspace_export_dialog.dart';
import 'all_documents_view.dart';
import 'document_attachments.dart';
import 'document_backlinks_dialog.dart';
import 'document_content.dart';
import 'document_editor_session.dart';
import 'document_favorite.dart';
import 'document_history_dialog.dart';
import 'document_outline_panel.dart';
import 'document_reference.dart';
import 'document_reference_dialog.dart';
import 'document_session.dart';
import 'document_top_bar.dart';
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
    this.onCaptureCountChanged,
    this.showAllDocuments = false,
    this.onShowAllDocuments,
    this.authenticatedScope,
    this.workspaceUsername,
    this.onSearchWorkspace,
    this.onOpenAgentConversation,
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
  final ValueChanged<int>? onCaptureCountChanged;
  final Object? Function()? authenticatedScope;
  final String? workspaceUsername;
  final VoidCallback? onSearchWorkspace;
  final ValueChanged<String>? onOpenAgentConversation;
  @override
  DocumentsScreenState createState() => DocumentsScreenState();
}

class DocumentsScreenState extends State<DocumentsScreen> {
  static final _noScopeProvider = Object();
  late final DocumentEditorSession _editor;
  DocumentSession? get session => _editor.session;
  EditorController get editorController => _editor.editorController;
  final _moreMenuController = ShadPopoverController();
  late final _favorite = DocumentFavorite(
    currentAccount: _currentAccount,
    onWriteUnconfirmed: () =>
        showKbToast(context, '更新收藏未确认，请重新读取收藏状态。', tone: KbStatusTone.warning),
  );
  bool _focusMode = false;
  bool _outlineOpen = false;
  final Object _sidebarSlotOwner = Object();
  WorkspaceSidebarSlotController? _sidebarSlot;
  final Object _mobileNavOwner = Object();
  WorkspaceMobileNavSlotController? _mobileNavSlot;
  (bool, bool)? _lastMobileNavSignature;
  int _sidebarRevision = 0;
  late final DocumentTreeController _tree;
  late final _transfers = DocumentTransfers(
    canLeave: canLeave,
    refreshDocuments: refreshDocumentList,
    onOpenDocument: (id) => widget.onOpenDocument(id),
    onError: _showError,
  );
  String? error;
  bool get loading => _editor.loading;
  final _createOperations =
      <({Object? account, String? parent, String title}), String>{};
  String? _focusCreatedDocument;
  bool _creating = false;
  late final _documentAttachments = DocumentAttachments(
    context: context,
    currentApi: () => widget.api,
    currentDocumentId: () => widget.documentId,
    currentAccount: _currentAccount,
    onError: _showError,
  );

  Future<void> _attachments() async {
    final id = widget.documentId;
    if (id != null) await _documentAttachments.show(id);
  }

  Object? _currentAccount() {
    final scope = widget.authenticatedScope;
    return scope == null ? _noScopeProvider : scope();
  }

  bool get _editingLocked => _editor.editingLocked;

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
      _syncSidebarSlot();
      _syncMobileNavSlot();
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
    _editor = DocumentEditorSession(
      context: () => context,
      source: () => (api: widget.api, documentId: widget.documentId),
      authenticatedScope: _currentAccount,
      attachmentUploading: () => _documentAttachments.uploading,
      pageOperationPending: () =>
          _documentAttachments.uploading || _creating || _transfers.importing,
      onOpenError: (message) => error = message,
      onInstalled: _documentInstalled,
      onSavedTitle: _tree.confirmTitle,
      onOpenConflictCopy: (id) {
        widget.onOpenDocument(id);
        unawaited(_tree.refresh());
      },
    )..addListener(_treeChanged);
    _tree.refresh();
    _open();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final slot = WorkspaceSidebarSlotScope.maybeOf(context);
    if (!identical(_sidebarSlot, slot)) {
      _sidebarSlot?.unbind('/documents', _sidebarSlotOwner);
      _sidebarSlot = slot;
    }
    final mobileSlot = WorkspaceMobileNavScope.maybeOf(context)?.controller;
    if (!identical(_mobileNavSlot, mobileSlot)) {
      _mobileNavSlot?.unbind('/documents', _mobileNavOwner);
      _mobileNavSlot = mobileSlot;
      _lastMobileNavSignature = null;
    }
  }

  void _syncMobileNavSlot() {
    final mobileSlot = _mobileNavSlot;
    if (mobileSlot == null) return;
    final isHome = widget.documentId == null && !widget.showAllDocuments;
    final overlayContent =
        isHome || (widget.showAllDocuments && session == null);
    final hideBottomNav = _focusMode && session != null;
    final signature = (overlayContent, hideBottomNav);
    if (_lastMobileNavSignature == signature) return;
    _lastMobileNavSignature = signature;
    mobileSlot.bind(
      '/documents',
      _mobileNavOwner,
      overlayContent: overlayContent,
      hideBottomNav: hideBottomNav,
    );
  }

  @override
  void didUpdateWidget(covariant DocumentsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    _tree.updateSource(widget.api, widget.authenticatedScope);
    unawaited(_favorite.select(widget.api, widget.documentId));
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

  void _treeChanged() {
    _sidebarRevision++;
    setState(() {});
    _syncSidebarSlot();
  }

  Widget _buildSidebarWidget(
    BuildContext sidebarContext, {
    Widget? header,
    Widget? footer,
    required bool unifiedShell,
  }) => DocumentTreeSidebar(
    key: const ValueKey('documents-sidebar-context'),
    tree: _tree,
    selectedDocumentId: widget.documentId,
    creating: _creating,
    header: header,
    footer: footer,
    unifiedShell: unifiedShell,
    onShowAllDocuments: widget.onShowAllDocuments == null
        ? null
        : () {
            WorkspaceMobileDrawerScope.maybeOf(sidebarContext)?.closeDrawer();
            widget.onShowAllDocuments!();
          },
    onOpen: _navigate,
    onCreate: (id) {
      WorkspaceMobileDrawerScope.maybeOf(sidebarContext)?.closeDrawer();
      return _create(parentId: id);
    },
    onMove: _move,
    onCopyLink: _copyPageLink,
    onImportMarkdown: _importMarkdown,
    onImportHtml: _importHtml,
    onTrash: _trash,
  );

  void _syncSidebarSlot() {
    final slot = _sidebarSlot;
    if (slot == null) return;
    slot.bind(
      '/documents',
      _sidebarSlotOwner,
      builder: (sidebarContext) =>
          _buildSidebarWidget(sidebarContext, unifiedShell: true),
      forceHidden: _focusMode,
      signature: (
        _sidebarRevision,
        widget.documentId,
        _creating,
        _focusMode,
        widget.onShowAllDocuments != null,
      ),
    );
  }

  Future<void> _open() {
    unawaited(_favorite.select(widget.api, widget.documentId));
    _tree.selectDocument(widget.documentId);
    if (widget.documentId == null) _focusCreatedDocument = null;
    return _editor.open();
  }

  void _documentInstalled(DocumentSession next) {
    if (_focusCreatedDocument != null && _focusCreatedDocument != next.id) {
      _focusCreatedDocument = null;
    }
    unawaited(_recordVisit(next.id));
  }

  Future<void> _recordVisit(String id) async {
    try {
      await widget.api.post('/api/v1/documents/$id/visit');
    } on Exception {
      // Recent activity is independent of the document edit.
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
      containsPlatformView: true,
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
    final api = widget.api;
    final id = widget.documentId;
    final account = widget.authenticatedScope?.call();
    if (id == null || !_isWorkspaceScope(api, account)) return;
    await showDocumentBacklinksDialog(
      context: context,
      api: api,
      documentId: id,
      isScopeCurrent: () =>
          _isWorkspaceScope(api, account) && widget.documentId == id,
      onOpenDocument: _navigate,
    );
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
          return _editor.prepareExport(
            current,
            isCurrent: () => _isWorkspaceScope(api, account),
          );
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
      _editor.clear(s);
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
    (load) => showDocumentTreeMoveDialog(context, load, id),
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
    _syncSidebarSlot();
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
            'content': createEmptyDocumentContent(blockId: operationId),
          },
        ) as Map,
      );
      final id = doc['id'] as String;
      if (!_isWorkspaceScope(api, account)) return;
      _createOperations.remove(key);
      if (_tree.search.text.isNotEmpty) _tree.search.clear();
      _focusCreatedDocument = id;
      widget.onOpenDocument(id);
      unawaited(_tree.refresh(expandParent: parentId));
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
        _syncSidebarSlot();
        if (session == previous && _editingLocked) await resumeEditing();
      }
    }
  }

  Future<bool> prepareExternalWrite(String documentId) =>
      _editor.prepareExternalWrite(documentId);

  Future<AgentInsertResult> insertAgentAnswer(
    String documentId,
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) => _editor.insertAgentAnswer(documentId, markdown, mode, excerpt);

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

  Future<void> refreshAfterAgent(String documentId) =>
      _editor.refreshAfterAgent(documentId);

  Future<void> resumeEditing() => _editor.resumeEditing();

  Future<bool> canLeave({bool keepLocked = false}) =>
      _editor.canLeave(keepLocked: keepLocked);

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
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (!await canLeave(keepLocked: true) || !_isWorkspaceScope(api, account)) {
      return;
    }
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
      containsPlatformView: true,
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
                  style: kb.uiTextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w600,
                    color: kb.ink,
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
    _sidebarSlot?.unbind('/documents', _sidebarSlotOwner);
    _mobileNavSlot?.unbind('/documents', _mobileNavOwner);
    _favorite.dispose();
    _editor.dispose();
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
    final usesShellSidebar = _sidebarSlot != null;
    if (usesShellSidebar) {
      _syncSidebarSlot();
    }
    _syncMobileNavSlot();

    final compact = isCompactViewport(context);
    final outlineOpen = _outlineOpen && !_focusMode && s != null;
    final bodyColumn = ColoredBox(
      key: const ValueKey('writing-canvas'),
      color: Colors.transparent,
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
            Expanded(
              key: const ValueKey('documents-loading-slot'),
              child: _buildDocumentLoadingSkeleton(),
            )
          else if (widget.showAllDocuments && s == null)
            Expanded(
              key: const ValueKey('all-documents-slot'),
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
              key: ValueKey((
                'workspace-home-slot',
                widget.api,
                _currentAccount(),
              )),
              child: WorkspaceHome(
                key: ValueKey((widget.api, _currentAccount())),
                api: widget.api,
                authenticatedScope: widget.authenticatedScope,
                username: widget.workspaceUsername,
                onSearch: widget.onSearchWorkspace,
                onOpenAgentConversation: widget.onOpenAgentConversation,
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
                onCaptureCountChanged: widget.onCaptureCountChanged,
              ),
            )
          else ...[
            DocumentTopBar(
              session: s,
              visibleAncestors: visibleAncestors,
              focusMode: _focusMode,
              showTrafficLightSpacer:
                  WorkspaceSidebarChromeScope.isCollapsedOf(context) ||
                  (widget.hideSidebar && widget.sidebarHeader != null),
              outlineOpen: _outlineOpen,
              favorite: _favorite,
              moreMenuController: _moreMenuController,
              canFindReplace: _canFindReplace,
              onToggleFocusMode: (value) {
                setState(() => _focusMode = value);
                _syncSidebarSlot();
                _syncMobileNavSlot();
              },
              onToggleOutline: () =>
                  setState(() => _outlineOpen = !_outlineOpen),
              onNavigate: _navigate,
              onResolveConflict: () => _editor.resolveConflict(s),
              onOpenAgent: () => widget.onOpenAgent(widget.documentId!),
              onHistory: _history,
              onExportPage: () => _exportPage(s),
              onExportMarkdown: _exportMarkdown,
              onMove: () => _move(s.id),
              onCopyPageLink: () => _copyPageLink(s.id),
              onOpenFindReplace: () {
                if (session == s) unawaited(openFindReplace());
              },
              onShowShortcuts: () {
                if (session == s && !s.composing) {
                  unawaited(showKeyboardShortcuts(context));
                }
              },
              onAttachments: _attachments,
              onBacklinks: _backlinks,
              onOpenBlog: widget.onOpenBlog == null
                  ? null
                  : () async {
                      if (await canLeave(keepLocked: true) && mounted) {
                        widget.onOpenBlog?.call(widget.documentId!);
                      }
                    },
              onTrashCurrent: _trashCurrent,
            ),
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
                      onPressed: () => _editor.resolveConflict(s),
                      child: const Text('查看并解决冲突'),
                    ),
                ],
              ),
            Expanded(
              child: Padding(
                padding: compact
                    ? const EdgeInsets.fromLTRB(8, 2, 8, 8)
                    : EdgeInsets.fromLTRB(
                        _focusMode ? 16 : 4,
                        2,
                        outlineOpen ? 0 : (_focusMode ? 16 : 12),
                        12,
                      ),
                // Approach A static non-blurred reading sheet (zero BackdropFilter
                // or opacity/scale/clip animations over EditorView).
                child: KbReadingSheet(
                  solid: true,
                  radius: compact
                      ? context.kb.radiusTile
                      : context.kb.radiusHeroPanel,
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
                    onComposingChanged: _editor.compositionChanged,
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
                      if (mounted) setState(() {});
                    },
                    onSave: s.save,
                    onAskAgent: widget.onAskAgentSelection == null
                        ? null
                        : (excerpt) =>
                              widget.onAskAgentSelection!(s.id, excerpt),
                    onAskAgentDiagram: widget.onAskAgentDiagram == null
                        ? null
                        : (id) => _askAgentDiagram(s, id),
                    onInternalLink: (id, block) =>
                        _navigate(id, blockId: block),
                    onPeekInternalLink: _peekReference,
                    referencePreviewApi: widget.api,
                    onCopyBlockLink: (blockId) => _copyPageLink(
                      s.id,
                      blockId: blockId,
                      linkedDocument: s,
                    ),
                    onOpenLink: (uri) =>
                        launchUrl(uri, mode: LaunchMode.externalApplication),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );

    final mainContent = WorkspaceContextPanelHost(
      key: const ValueKey('document-main'),
      open: outlineOpen,
      panelScope: widget.documentId,
      narrowBreakpoint: kCompactViewportBreakpoint,
      wideWidth: 280,
      narrowWidth: (MediaQuery.sizeOf(context).width * 0.82).clamp(
        240.0,
        296.0,
      ),
      content: KbViewTransition(
        destination: (widget.documentId, widget.showAllDocuments),
        enabled:
            s == null &&
            (widget.documentId == null || widget.documentId!.isEmpty),
        child: bodyColumn,
      ),
      onDismiss: () => setState(() => _outlineOpen = false),
      panel: !outlineOpen
          ? null
          : DocumentOutlinePanel(
              content: Map<String, dynamic>.from(
                s.current.content['editor'] as Map,
              ),
              onOpen: (id) {
                if (compact) setState(() => _outlineOpen = false);
                unawaited(editorController.focusBlock(id));
              },
              onClose: () => setState(() => _outlineOpen = false),
            ),
    );

    return ensureKbShadTheme(
      context,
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
        child: usesShellSidebar
            ? mainContent
            : widget.sidebarHeader != null
            ? WorkspaceSidebarFrame(
                hidden: _focusMode || widget.hideSidebar,
                sidebar: _buildSidebarWidget(
                  context,
                  header: widget.sidebarHeader,
                  footer: widget.sidebarFooter,
                  unifiedShell: false,
                ),
                content: mainContent,
              )
            : Row(
                children: [
                  if (!_focusMode && !widget.hideSidebar)
                    SizedBox(
                      width: 240,
                      child: _buildSidebarWidget(context, unifiedShell: false),
                    ),
                  Expanded(child: mainContent),
                ],
              ),
      ),
    );
  }
}
