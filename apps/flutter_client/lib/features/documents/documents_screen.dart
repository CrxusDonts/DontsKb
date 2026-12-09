import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_navigation.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/document_draft_store.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import '../agent/agent_workflow.dart';
import '../blog/document_share_dialog.dart';
import '../settings/shortcuts_settings.dart';
import '../settings/workspace_export_dialog.dart';
import 'all_documents_view.dart';
import 'document_attachments.dart';
import 'document_backlinks_dialog.dart';
import 'document_content.dart';
import 'document_editor_pane.dart';
import 'document_editor_session.dart';
import 'document_favorite.dart';
import 'document_history_dialog.dart';
import 'document_mobile_layout.dart';
import 'document_reference.dart';
import 'document_reference_dialog.dart';
import 'document_session.dart';
import 'document_touch_tree_list.dart';
import 'document_transfers.dart';
import 'document_tree_controller.dart';
import 'document_tree_move.dart';
import 'document_tree_move_dialog.dart';
import 'document_tree_sidebar.dart';
import 'documents_screen_views.dart';
import 'foldable_documents_split_pane.dart';
import 'mobile_documents_hub.dart';
import 'workspace_home.dart';

part 'documents_screen_actions.dart';

enum DocumentWorkspaceCommand { create, importMarkdown, trash }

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
    this.mobileTopBar,
    this.onBack,
    this.isMobile,
    this.draftStore,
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
  final Widget? sidebarHeader, sidebarFooter;
  final bool showAllDocuments;
  final VoidCallback? onQuickCapture,
      onOpenCaptures,
      onShowAllDocuments,
      onSearchWorkspace,
      onBack;
  final ValueChanged<String>? onOpenBlog,
      onOpenCapture,
      onOpenAgentConversation;
  final ValueChanged<int>? onCaptureCountChanged;
  final Object? Function()? authenticatedScope;
  final String? workspaceUsername;
  final Widget? mobileTopBar;
  final bool? isMobile;
  final DocumentDraftStore? draftStore;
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
  bool _foldablePaneCollapsed = false;
  final Object _sidebarSlotOwner = Object();
  WorkspaceSidebarSlotController? _sidebarSlot;
  final Object _mobileNavOwner = Object();
  WorkspaceMobileNavSlotController? _mobileNavSlot;
  (bool, bool)? _lastMobileNavSignature;
  int _sidebarRevision = 0;
  late final DocumentTreeController _tree;
  late final DocumentNavigationController _navigation;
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

  void _updateState(VoidCallback fn) => setState(fn);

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
    _navigation = DocumentNavigationController(
      api: widget.api,
      authenticatedScope: widget.authenticatedScope,
    );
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
      draftStore: widget.draftStore,
      enableLocalDrafts: widget.authenticatedScope != null,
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
    final hasDocument =
        widget.documentId != null && widget.documentId!.isNotEmpty;
    final isHome = !hasDocument && !widget.showAllDocuments;
    final overlayContent =
        isHome || (widget.showAllDocuments && session == null);
    final hideBottomNav = (_focusMode && session != null) || hasDocument;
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
    _navigation.updateSource(widget.api, widget.authenticatedScope);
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

  Future<bool> prepareExternalWrite(String documentId) =>
      _editor.prepareExternalWrite(documentId);

  Future<AgentInsertResult> insertAgentAnswer(
    String documentId,
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) => _editor.insertAgentAnswer(documentId, markdown, mode, excerpt);

  Future<void> refreshAfterAgent(String documentId) =>
      _editor.refreshAfterAgent(documentId);

  Future<void> resumeEditing() => _editor.resumeEditing();

  Future<bool> canLeave({bool keepLocked = false}) =>
      _editor.canLeave(keepLocked: keepLocked);

  @override
  void dispose() {
    _sidebarSlot?.unbind('/documents', _sidebarSlotOwner);
    _mobileNavSlot?.unbind('/documents', _mobileNavOwner);
    _favorite.dispose();
    _editor.dispose();
    _moreMenuController.dispose();
    _navigation.dispose();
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
    final mode = documentViewportModeOf(context, isMobile: widget.isMobile);
    final isDesktop = mode == DocumentViewportMode.desktop;
    final isFoldableWide = mode == DocumentViewportMode.foldableWide;
    final isMobileSinglePane =
        mode == DocumentViewportMode.compact ||
        mode == DocumentViewportMode.foldablePortrait;

    final usesShellSidebar = _sidebarSlot != null;
    if (usesShellSidebar) {
      if (isDesktop || isFoldableWide) {
        _syncSidebarSlot();
      } else {
        _sidebarSlot!.unbind('/documents', _sidebarSlotOwner);
      }
    }
    _syncMobileNavSlot();
    if (!isDesktop) {
      _navigation.ensureLoaded();
    }

    final compact = isCompactViewport(context);
    final outlineOpen = _outlineOpen && !_focusMode && s != null;

    Widget buildErrorBanner() => DocumentInlineAlert(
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
    );

    Widget buildEditor(DocumentSession current) => _buildDocumentEditorPane(
      current,
      visibleAncestors: visibleAncestors,
      compact: compact,
      mobileSlimMode: isMobileSinglePane,
      foldableWide: isFoldableWide,
    );

    Widget buildCanvas(Widget emptySlot) => ColoredBox(
      key: const ValueKey('writing-canvas'),
      color: Colors.transparent,
      child: Column(
        children: [
          if (error != null) buildErrorBanner(),
          if (loading)
            const Expanded(
              key: ValueKey('documents-loading-slot'),
              child: DocumentLoadingSkeleton(),
            )
          else if (s != null)
            Expanded(child: buildEditor(s))
          else
            emptySlot,
        ],
      ),
    );

    final Widget bodyContent;
    if (isMobileSinglePane) {
      bodyContent = buildCanvas(
        Expanded(
          key: const ValueKey('mobile-documents-hub-slot'),
          child: MobileDocumentsHub(
            api: widget.api,
            tree: _tree,
            navigation: _navigation,
            creating: _creating,
            mobileTopBar: widget.mobileTopBar,
            initialTab: widget.showAllDocuments
                ? MobileDocumentsTab.all
                : MobileDocumentsTab.tree,
            onOpenDocument: _navigate,
            onCreate: (parentId) => _create(parentId: parentId),
            onMove: _move,
            onCopyLink: _copyPageLink,
            onShare: (item) => _shareDocumentById(item.id, item.title),
            onTrashDocument: _trashDocumentById,
            onImportMarkdown: _importMarkdown,
            onImportHtml: _importHtml,
            onOpenTrash: _trash,
            onPeekDocument: _peekReference,
            onSearchWorkspace: widget.onSearchWorkspace,
          ),
        ),
      );
    } else if (isFoldableWide) {
      final Widget emptySlot = widget.showAllDocuments
          ? Expanded(
              key: const ValueKey('all-documents-slot'),
              child: AllDocumentsView(
                api: widget.api,
                tree: _tree.nodes,
                onOpenDocument: _navigate,
                onPeekDocument: _peekReference,
                onCreate: _create,
              ),
            )
          : Expanded(
              child: FoldableDocumentsEmptyPane(
                navigation: _navigation,
                treeNodes: _tree.nodes,
                treePaneOpen: !_foldablePaneCollapsed,
                creating: _creating,
                onToggleTreePane: () => setState(
                  () => _foldablePaneCollapsed = !_foldablePaneCollapsed,
                ),
                onOpenDocument: _navigate,
                onCreate: _create,
              ),
            );
      bodyContent = FoldableDocumentsSplitPane(
        tree: _tree,
        navigation: _navigation,
        selectedDocumentId: widget.documentId,
        creating: _creating,
        collapsed: _foldablePaneCollapsed,
        focusMode: _focusMode,
        onOpenDocument: _navigate,
        onCreate: (parentId) => _create(parentId: parentId),
        onMove: _move,
        onCopyLink: _copyPageLink,
        onShare: (item) => _shareDocumentById(item.id, item.title),
        onTrashDocument: _trashDocumentById,
        rightPane: buildCanvas(emptySlot),
      );
    } else {
      final Widget emptySlot = widget.showAllDocuments
          ? Expanded(
              key: const ValueKey('all-documents-slot'),
              child: AllDocumentsView(
                api: widget.api,
                tree: _tree.nodes,
                onOpenDocument: _navigate,
                onPeekDocument: _peekReference,
                onCreate: _create,
              ),
            )
          : Expanded(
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
            );
      bodyContent = buildCanvas(emptySlot);
    }

    return DocumentsScreenShell(
      documentId: widget.documentId,
      showAllDocuments: widget.showAllDocuments,
      session: s,
      outlineOpen: outlineOpen,
      focusMode: _focusMode,
      hideSidebar: !isDesktop || widget.hideSidebar,
      usesShellSidebar: !isDesktop || usesShellSidebar,
      hasSidebarHeader: widget.sidebarHeader != null,
      body: bodyContent,
      buildSidebar: (context, {required withHeaderFooter}) =>
          _buildSidebarWidget(
            context,
            header: withHeaderFooter ? widget.sidebarHeader : null,
            footer: withHeaderFooter ? widget.sidebarFooter : null,
            unifiedShell: false,
          ),
      onDismissOutline: () => setState(() => _outlineOpen = false),
      onOpenOutlineBlock: (id) {
        if (compact || !isDesktop) setState(() => _outlineOpen = false);
        unawaited(editorController.focusBlock(id));
      },
      onToggleFocusMode: toggleFocusMode,
      onSaveShortcut: () {
        session?.save();
      },
    );
  }
}
