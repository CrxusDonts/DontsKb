part of 'dontskb_app.dart';

const List<WorkspaceSearchCommand> _kDontsKbPaletteCommands = [
  (id: 'create', label: '新建页面', icon: LucideIcons.plus, keywords: ['创建']),
  (id: 'import', label: '导入 Markdown', icon: LucideIcons.upload, keywords: []),
  (
    id: '/documents?view=all',
    label: '全部文档',
    icon: LucideIcons.list,
    keywords: ['页面列表', '全部页面'],
  ),
  (
    id: '/documents',
    label: '首页',
    icon: LucideIcons.house,
    keywords: ['知识库', '页面'],
  ),
  (id: '/captures', label: '收集箱', icon: LucideIcons.inbox, keywords: []),
  (id: '/agent', label: 'Agent', icon: LucideIcons.sparkles, keywords: ['助手']),
  (
    id: 'quick-capture',
    label: '快速收集',
    icon: LucideIcons.penLine,
    keywords: ['随手记'],
  ),
  (id: '/blog', label: '博客管理', icon: LucideIcons.globe, keywords: ['发布']),
  (id: '/settings', label: '设置', icon: LucideIcons.settings, keywords: []),
  (
    id: '/tool',
    label: '工具工作区',
    icon: LucideIcons.wrench,
    keywords: ['搜索', '工具'],
  ),
  (id: 'trash', label: '回收站', icon: LucideIcons.trash2, keywords: []),
  (id: 'shortcuts', label: '键盘快捷键', icon: LucideIcons.keyboard, keywords: []),
  (id: 'light', label: '浅色', icon: LucideIcons.sun, keywords: ['主题']),
  (id: 'dark', label: '深色', icon: LucideIcons.moon, keywords: ['暗色', '主题']),
  (id: 'system', label: '跟随系统', icon: LucideIcons.monitor, keywords: ['主题']),
];

extension _DontsKbAppCommands on _DontsKbAppState {
  Future<void> _openAgentSettings(String? conversationId) =>
      _openAgentSettingsSection(conversationId, 'agent');

  Future<void> _openAgentSettingsSection(
    String? conversationId,
    String section,
  ) async {
    if (!await _canLeave() || !mounted) return;
    final resolvedSection = section == 'memory' ? 'agent' : section;
    await _router.push<void>(
      _appLocation('/settings', {
        'section': resolvedSection,
        if (section == 'memory') 'tab': 'memory',
        'conversation': ?conversationId,
      }),
    );
  }

  Future<void> _openContextAgentSettings(String? conversationId) =>
      _openContextAgentSettingsSection(conversationId, 'agent');

  Future<void> _openContextAgentSettingsSection(
    String? conversationId,
    String section,
  ) async {
    final context = _navigator.currentContext;
    if (!mounted || context == null) return;
    final category = section == 'connections'
        ? SettingsCategory.connections
        : SettingsCategory.agent;
    await showKbDialog<void>(
      context: context,
      builder: (context) {
        final kb = context.kb;
        final viewport = MediaQuery.sizeOf(context);
        return Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, 960.0),
              maxHeight: math.min(viewport.height * 0.86, 730.0),
            ),
            child: SettingsScreen(
              api: widget.session.api,
              accountPreferences: _preferences,
              onImported: _refreshImportedDocuments,
              onTrashRestored: _refreshRestoredItems,
              initialCategory: category,
              initialAgentTab: section == 'memory'
                  ? AgentSettingsTab.memory
                  : null,
              conversationId: conversationId,
              onClose: () => Navigator.pop(context),
              onOpenAgent: () {
                Navigator.pop(context);
                unawaited(_navigate('/agent'));
              },
            ),
          ),
        );
      },
    );
  }

  Future<void> _reviewWorkflowDocument(String id, String? blockId) async {
    final current = _router.routeInformationProvider.value.uri;
    final target = _appLocation('/documents', {'id': id, 'block': ?blockId});
    if (current.path != '/documents' || current.queryParameters['id'] != id) {
      await _navigate(target);
      return;
    }
    await _documents.currentState?.refreshAfterAgent(id);
    if (!mounted || _router.routeInformationProvider.value.uri != current) {
      return;
    }
    _agentContext.value = null;
    if (current.toString() != target) _router.go(target);
  }

  Future<void> _openMobileAccountSheet() async {
    final context = _navigator.currentContext;
    if (!mounted || context == null) return;
    ShadToaster.maybeOf(context)?.hide();
    await showWorkspaceMobileAccountSheet(
      context: context,
      api: widget.session.api,
      authorized: () => _authenticatedAccount() != null,
      cacheScope: widget.session.account?.id,
      username: widget.session.account?.username ?? '',
      themePreference: _themePreference.value,
      onSelectTheme: (next) => unawaited(_setThemePreference(next)),
      onSearch: () => unawaited(_search()),
      onOpenBlog: () => unawaited(_navigate('/blog')),
      onOpenTrash: () =>
          unawaited(_openWorkspaceSettings(SettingsCategory.trash)),
      onOpenSettings: () =>
          unawaited(_openWorkspaceSettings(SettingsCategory.general)),
      onSignOut: () => unawaited(_signOut()),
    );
  }

  Future<void> _openMobileQuickCapture() async {
    final context = _navigator.currentContext;
    if (!mounted || context == null) return;
    ShadToaster.maybeOf(context)?.hide();
    final result = await showWorkspaceQuickCaptureSheet(
      context: context,
      api: widget.session.api,
      assets: _assets,
      authenticatedScope: _authenticatedAccount,
    );
    if (!mounted || result == null) return;
    _updateCaptureCount(_captureCount.value + 1);
    unawaited(_captures.currentState?.load());
    if (result.openInAgent) {
      final currentPath = _router.routeInformationProvider.value.uri.path;
      final navContext = _navigator.currentContext;
      if (navContext != null &&
          navContext.mounted &&
          isFoldableWide(navContext) &&
          currentPath == '/captures') {
        _agentContext.value = (
          path: '/captures',
          id: result.captureId,
          captureIds: List<String>.unmodifiable(<String>[result.captureId]),
          excerpt: null,
          workflow: null,
        );
        return;
      }
      await _navigate(_appLocation('/agent', {'capture': result.captureId}));
      return;
    }
    final toastContext = _navigator.currentContext;
    if (toastContext != null && toastContext.mounted) {
      showKbToast(
        toastContext,
        '已保存为收集卡片',
        tone: KbStatusTone.success,
        actionLabel: '查看',
        onAction: () => unawaited(_openCaptureResult(result.captureId)),
      );
    }
  }

  Future<void> _quickCapture() async {
    if (_isMobile) {
      await _openMobileQuickCapture();
      return;
    }
    final captures = _captures.currentState;
    if (captures != null) {
      captures.openQuickCapture();
      return;
    }
    if (await _canLeave(keepLocked: true) && mounted) {
      _captureOnOpen = true;
      _router.go('/captures');
    }
  }

  Future<void> _openWorkspaceSettings(SettingsCategory category) async {
    if (_router.routeInformationProvider.value.uri.path == '/settings') {
      if (_settings.currentState case final page?) {
        page.showCategory(category);
        return;
      }
    }
    await _navigate(
      category == SettingsCategory.general
          ? '/settings'
          : _appLocation('/settings', {'section': category.name}),
    );
  }

  Future<void> _selectAccountAction(WorkspaceAccountAction action) =>
      switch (action) {
        WorkspaceAccountAction.settings => _openWorkspaceSettings(
          SettingsCategory.general,
        ),
        WorkspaceAccountAction.trash => _openWorkspaceSettings(
          SettingsCategory.trash,
        ),
        WorkspaceAccountAction.shortcuts => _openWorkspaceSettings(
          SettingsCategory.shortcuts,
        ),
        WorkspaceAccountAction.logout => _signOut(),
      };

  Future<void> _search() async {
    final context = _navigator.currentContext;
    final session = widget.session;
    final owner = session.account;
    if (context == null ||
        _searchOpen ||
        owner == null ||
        session.reauthenticationRequired) {
      return;
    }
    bool isCurrent() =>
        mounted &&
        identical(widget.session, session) &&
        identical(session.account, owner) &&
        !session.reauthenticationRequired;

    final treeRequest = CancelToken();
    Future<List<dynamic>>? tree;
    Future<List<dynamic>> loadTree() async {
      if (!isCurrent()) return const [];
      final loading = tree ??= session.api
          .get('/api/v1/document-tree', cancelToken: treeRequest)
          .then((value) {
            if (value is! List) throw const FormatException('无效的文档树');
            return value;
          });
      try {
        return await loading;
      } on Exception {
        if (identical(tree, loading)) tree = null;
        rethrow;
      }
    }

    _searchOpen = true;
    try {
      final choice = await showKbDialog<WorkspaceSearchChoice>(
        context: context,
        builder: (_) => ListenableBuilder(
          listenable: session,
          builder: (context, _) => isCurrent()
              ? DocumentSearchDialog(
                  api: session.api,
                  commands: _kDontsKbPaletteCommands,
                  loadTree: loadTree,
                  canCreatePage: true,
                )
              : ShadDialog.alert(
                  title: const Text('当前会话已失效'),
                  description: const Text('请重新登录后继续搜索工作区内容。'),
                  actions: <Widget>[
                    ShadButton.outline(
                      onPressed: () => Navigator.pop(context),
                      child: const Text('关闭'),
                    ),
                  ],
                ),
        ),
      );
      if (choice == null || !context.mounted || !isCurrent()) return;
      switch (choice.kind) {
        case 'capture':
          await _openCaptureResult(choice.id);
        case 'document':
          await _openSearchDocument((
            documentId: choice.id,
            blockId: choice.blockId,
          ));
        case 'peekDocument':
          final target = await showKbDialog<DocumentReference>(
            context: context,
            containsPlatformView: true,
            builder: (_) => DocumentReferenceDialog(
              api: session.api,
              target: (documentId: choice.id, blockId: choice.blockId),
              pathFor: (id) async =>
                  documentLocationLabel(await loadTree(), id),
              authenticatedScope: () => isCurrent() ? owner : null,
            ),
          );
          if (target != null && isCurrent()) await _openSearchDocument(target);
        case 'command':
          await _runPaletteCommand(choice.id);
        case 'createDocument':
          await _runDocumentCommand(
            DocumentWorkspaceCommand.create,
            title: choice.id,
          );
      }
    } finally {
      _searchOpen = false;
      treeRequest.cancel();
    }
  }

  Future<void> _openSearchDocument(DocumentReference target) async {
    final open = _router.routeInformationProvider.value.uri;
    if (open.path == '/documents' &&
        open.queryParameters['id'] == target.documentId) {
      if (target.blockId case final block?) {
        await _documents.currentState?.editorController.focusBlock(
          block,
          highlight: true,
        );
      }
    } else {
      await _navigate(
        _appLocation('/documents', {
          'id': target.documentId,
          'block': ?target.blockId,
        }),
      );
    }
  }

  Future<void> _openCaptureResult(String id) async {
    if (_captures.currentState case final captures?) {
      await captures.select(id);
    } else {
      await _navigate(
        _appLocation('/captures', {'id': id}),
        requestedBy: _authenticatedAccount(),
      );
    }
  }

  Future<void> _showShortcuts() async {
    final context = _navigator.currentContext;
    if (context == null) return;
    await showKeyboardShortcuts(context);
  }

  Future<void> _runDocumentCommand(
    DocumentWorkspaceCommand command, {
    String title = '',
  }) async {
    final owner = widget.session.account;
    if (owner == null || widget.session.reauthenticationRequired) return;
    if (_documents.currentState case final documents?) {
      await documents.runWorkspaceCommand(command, title: title);
    } else if (await _canLeave(keepLocked: true) &&
        mounted &&
        identical(widget.session.account, owner) &&
        !widget.session.reauthenticationRequired) {
      _agentContext.value = null;
      _documentCommandOnOpen = (command: command, title: title, owner: owner);
      _router.go('/documents');
    }
  }

  Future<void> _setThemePreference(String next) async {
    final owner = widget.session.account?.id;
    if (!_preferences.ready) await _preferences.load();
    if (!mounted || owner == null || widget.session.account?.id != owner) {
      return;
    }
    await _preferences.update('theme', next);
    if (_preferences.status == AccountPreferencesStatus.failed) {
      final context = _navigator.currentContext;
      if (context != null && context.mounted) {
        showKbToast(context, '主题尚未保存，可在设置中重试。', tone: KbStatusTone.warning);
      }
    }
  }

  Future<void> _cycleTheme() {
    final current = _preferences.values?['theme'] as String? ?? 'system';
    final next = switch (current) {
      'light' => 'dark',
      'dark' => 'system',
      _ => 'light',
    };
    return _setThemePreference(next);
  }

  Future<void> _runPaletteCommand(String command) async {
    switch (command) {
      case 'create':
        await _runDocumentCommand(DocumentWorkspaceCommand.create);
      case 'import':
        await _runDocumentCommand(DocumentWorkspaceCommand.importMarkdown);
      case 'trash':
        await _openWorkspaceSettings(SettingsCategory.trash);
      case 'quick-capture':
        await _quickCapture();
      case 'shortcuts':
        await _showShortcuts();
      case 'light' || 'dark' || 'system':
        await _setThemePreference(command);
      default:
        await _navigate(command);
    }
  }

  Future<void> _reauthenticate() async {
    final context = _navigator.currentContext;
    if (context == null) return;
    await showKbDialog<void>(
      context: context,
      builder: (dialogContext) {
        final kb = dialogContext.kb;
        final viewport = MediaQuery.sizeOf(dialogContext);
        return Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, 420.0),
              maxHeight: math.min(viewport.height * 0.85, 520.0),
            ),
            child: Stack(
              children: <Widget>[
                SingleChildScrollView(
                  child: LoginScreen(
                    session: widget.session,
                    embedded: true,
                    onSuccess: () => Navigator.pop(dialogContext),
                  ),
                ),
                Positioned(
                  top: 10,
                  right: 10,
                  child: WorkspaceIconButton(
                    tooltip: '关闭',
                    icon: LucideIcons.x,
                    onPressed: () => Navigator.pop(dialogContext),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
