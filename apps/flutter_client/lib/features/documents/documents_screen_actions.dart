part of 'documents_screen.dart';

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

extension _DocumentsScreenActions on DocumentsScreenState {
  Future<void> _attachments() async {
    final id = widget.documentId;
    if (id != null) await _documentAttachments.show(id);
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
    final confirm = await showRestoreVersionConfirmDialog(context, target);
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
    if (mounted) _updateState(() => error = '$message：$e');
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
    final accept = await showTrashDocumentConfirmDialog(context);
    if (accept != true || !await canLeave(keepLocked: true)) return;
    try {
      await widget.api.post(
        '/api/v1/documents/${widget.documentId}/trash',
        data: {'baseRevision': s.revision},
      );
      await s.discardLocalDraft();
      _editor.clear(s);
      await _tree.refresh();
      if (mounted) _updateState(() {});
    } catch (e) {
      await _showError('移到回收站失败，请刷新后核对', e);
    } finally {
      if (mounted && session == s) await resumeEditing();
    }
  }

  Future<void> _trash() => showWorkspaceTrashDialog(
    context,
    api: widget.api,
    onDocumentRestored: () {
      if (mounted) unawaited(_tree.refresh());
    },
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
    _updateState(() => _creating = true);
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
        _updateState(() => _creating = false);
        _syncSidebarSlot();
        if (session == previous && _editingLocked) await resumeEditing();
      }
    }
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

  Future<void> _handleMobileBack() async {
    if (!await canLeave(keepLocked: false) || !mounted) return;
    if (widget.onBack != null) {
      widget.onBack!();
    } else {
      await Navigator.maybePop(context);
    }
  }

  Future<void> _shareDocumentById(String id, String title) =>
      showDocumentShareDialog(
        context,
        api: widget.api,
        documentId: id,
        documentTitle: title,
        beforeShare: id == widget.documentId
            ? () => canLeave(keepLocked: false)
            : null,
      );

  Future<void> _trashDocumentById(DocumentTreeItem item) async {
    if (item.id == widget.documentId && session != null) {
      await _trashCurrent();
      return;
    }
    final api = widget.api;
    final account = widget.authenticatedScope?.call();
    if (!_isWorkspaceScope(api, account)) return;
    final accept = await showTrashDocumentConfirmDialog(context);
    if (accept != true || !_isWorkspaceScope(api, account)) return;
    try {
      final doc = await api.get(
        '/api/v1/documents/${Uri.encodeComponent(item.id)}',
      );
      if (!_isWorkspaceScope(api, account)) return;
      final revision = doc is Map ? doc['revision'] : null;
      await api.post(
        '/api/v1/documents/${Uri.encodeComponent(item.id)}/trash',
        data: {'baseRevision': ?revision},
      );
      if (!_isWorkspaceScope(api, account)) return;
      await Future.wait([_tree.refresh(), _navigation.refresh()]);
      if (mounted) {
        showKbToast(context, '已移到回收站');
      }
    } catch (e) {
      if (_isWorkspaceScope(api, account)) {
        await _showError('移到回收站失败，请刷新后核对', e);
      }
    }
  }

  Widget _buildDocumentEditorPane(
    DocumentSession s, {
    required List<Map<String, dynamic>> visibleAncestors,
    required bool compact,
    required bool mobileSlimMode,
    required bool foldableWide,
  }) => DocumentEditorPane(
    api: widget.api,
    documentId: widget.documentId!,
    initialBlockId: widget.initialBlockId,
    session: s,
    editorController: editorController,
    visibleAncestors: visibleAncestors,
    focusMode: _focusMode,
    showTrafficLightSpacer:
        WorkspaceSidebarChromeScope.isCollapsedOf(context) ||
        (widget.hideSidebar && widget.sidebarHeader != null),
    outlineOpen: _outlineOpen,
    compact: compact,
    mobileSlimMode: mobileSlimMode,
    onBack: mobileSlimMode ? () => unawaited(_handleMobileBack()) : null,
    foldableWide: foldableWide,
    treePaneOpen: !_foldablePaneCollapsed,
    onToggleTreePane: foldableWide
        ? () => _updateState(
            () => _foldablePaneCollapsed = !_foldablePaneCollapsed,
          )
        : null,
    favorite: _favorite,
    moreMenuController: _moreMenuController,
    canFindReplace: _canFindReplace,
    onToggleFocusMode: (value) {
      _updateState(() => _focusMode = value);
      _syncSidebarSlot();
      _syncMobileNavSlot();
    },
    onToggleOutline: () => _updateState(() => _outlineOpen = !_outlineOpen),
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
    onShareDocument: () {
      final id = widget.documentId;
      if (id == null) return;
      unawaited(_shareDocumentById(id, s.current.title));
    },
    onOpenBlog: widget.onOpenBlog == null
        ? null
        : () async {
            if (await canLeave(keepLocked: true) && mounted) {
              widget.onOpenBlog?.call(widget.documentId!);
            }
          },
    onTrashCurrent: _trashCurrent,
    onComposingChanged: _editor.compositionChanged,
    onAvailabilityChanged: (available) {
      if (available && session == s && _focusCreatedDocument == s.id) {
        _focusCreatedDocument = null;
        unawaited(editorController.focusTitle());
      }
      if (mounted) _updateState(() {});
    },
    onAskAgent: widget.onAskAgentSelection == null
        ? null
        : (excerpt) => widget.onAskAgentSelection!(s.id, excerpt),
    onAskAgentDiagram: widget.onAskAgentDiagram == null
        ? null
        : (id) => _askAgentDiagram(s, id),
    onInternalLink: (id, block) => _navigate(id, blockId: block),
    onPeekInternalLink: _peekReference,
    onCopyBlockLink: (blockId) =>
        _copyPageLink(s.id, blockId: blockId, linkedDocument: s),
  );
}
