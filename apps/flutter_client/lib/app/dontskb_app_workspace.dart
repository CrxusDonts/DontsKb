part of 'dontskb_app.dart';

extension _DontsKbAppWorkspace on _DontsKbAppState {
  Widget _sidebarHeader(
    String path, {
    required bool homeSelected,
    required int captureCount,
  }) => WorkspaceSidebarHeader(
    path: path,
    homeSelected: homeSelected,
    captureCount: captureCount,
    onToggle: _toggleSidebar,
    onSearch: _search,
    onNavigate: _navigate,
  );

  Widget _sidebarFooter(String path) => WorkspaceSidebarFooter(
    path: path,
    username: widget.session.account?.username ?? '',
    themePreference: _themePreference.value,
    onToggleTheme: () => unawaited(_cycleTheme()),
    onNavigate: _navigate,
    onQuickCapture: _quickCapture,
    onAccountAction: _selectAccountAction,
  );

  Widget _sessionGate(Widget content) => ListenableBuilder(
    listenable: widget.session,
    child: content,
    builder: (context, child) {
      return Column(
        children: <Widget>[
          if (widget.session.reauthenticationRequired)
            KbBanner(
              key: const ValueKey('session-reauth-banner'),
              tone: KbStatusTone.warning,
              message: '登录已失效。当前窗口的修改仍然保留。',
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _reauthenticate,
                child: const Text('重新登录'),
              ),
            ),
          Expanded(child: child!),
        ],
      );
    },
  );

  Widget _contextPanel(String path, Widget content) => ValueListenableBuilder(
    valueListenable: _agentContext,
    child: content,
    builder: (context, selection, content) {
      final isOpen = selection != null && selection.path == path;
      Widget? panel;
      if (isOpen) {
        final document = path == '/documents';
        final target = selection.id;
        panel = AgentScreen(
          key: ValueKey((path, target)),
          api: widget.session.api,
          draftBook: _agentDrafts,
          authenticatedScope: _authenticatedAccount,
          onOpenSettings: _openContextAgentSettings,
          onOpenSettingsSection: _openContextAgentSettingsSection,
          documentId: document ? target : null,
          captureId: document || selection.captureIds.length != 1
              ? null
              : selection.captureIds.single,
          captureIds: document ? const [] : selection.captureIds,
          excerpt: selection.excerpt,
          workflow: selection.workflow,
          onReviewWorkflowDocument: _reviewWorkflowDocument,
          onInsertAnswer: document
              ? (markdown, mode, excerpt) async =>
                    await _documents.currentState?.insertAgentAnswer(
                      target,
                      markdown,
                      mode,
                      excerpt,
                    ) ??
                    AgentInsertResult.unavailable
              : null,
          onClose: () => _agentContext.value = null,
          onOpenDocument: (id) =>
              _navigate(_appLocation('/documents', {'id': id})),
          beforeSend: document
              ? () async =>
                    await _documents.currentState?.prepareExternalWrite(
                      target,
                    ) ??
                    false
              : null,
          beforeDocumentWrite: (id) async =>
              await _documents.currentState?.prepareExternalWrite(id) ?? true,
          onBusinessApplied: document
              ? () => _documents.currentState?.refreshAfterAgent(target)
              : () => _captures.currentState?.load(),
        );
      }

      return WorkspaceContextPanelHost(
        open: isOpen,
        panelScope: (path, widget.session.account),
        content: content!,
        panel: panel,
        onDismiss: () => _agentContext.value = null,
      );
    },
  );

  Widget _workspace(Uri uri, Widget content) {
    final path = uri.path;
    final documentId = uri.queryParameters['id'];
    final showAllDocuments = uri.queryParameters['view'] == 'all';
    final homeActive =
        path == '/documents' &&
        (documentId == null || documentId.isEmpty) &&
        !showAllDocuments;
    final editingDocument =
        path == '/documents' && documentId != null && documentId.isNotEmpty;
    final atmosphereVariant = homeActive
        ? KbAtmosphereVariant.scenic
        : KbAtmosphereVariant.quiet;
    final scaffold = Builder(
      builder: (context) {
        final compact = isCompactViewport(context);
        final mediaPadding = MediaQuery.paddingOf(context);
        final topInset = mediaPadding.top;
        final bottomInset = mediaPadding.bottom;
        final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 120;

        return PopScope(
          canPop: !_isMobile,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop && _isMobile) {
              unawaited(_handleBackNavigation(uri));
            }
          },
          // Paint Native atmosphere behind SafeArea so mist & warm glow flow
          // edge-to-edge under the Android status bar and floating bottom bar.
          child: KbAtmosphereBackdrop(
            variant: atmosphereVariant,
            child: Scaffold(
              backgroundColor: Colors.transparent,
              body: SafeArea(
                top: topInset > 0,
                bottom: false,
                child: _sessionGate(
                  WorkspaceSidebarSlotScope(
                    controller: _sidebarSlot,
                    child: ListenableBuilder(
                      listenable: _sidebarVisibilityListenable,
                      child: _contextPanel(
                        path,
                        ListenableBuilder(
                          listenable: _mobileNavListenable,
                          child: KbViewTransition(
                            destination: path,
                            enabled: !editingDocument,
                            child: content,
                          ),
                          builder: (context, routeContent) {
                            final routeHidesNav = _mobileNavSlot
                                .hidesBottomNavFor(path);
                            final showBottomNav =
                                compact && !keyboardOpen && !routeHidesNav;
                            final overlayContent =
                                _mobileNavSlot.overlaysContentFor(path) ||
                                homeActive;
                            final contentBottomInset =
                                showBottomNav && !overlayContent
                                ? kWorkspaceMobileBottomBarSpace + bottomInset
                                : 0.0;
                            return WorkspaceMobileNavScope(
                              controller: _mobileNavSlot,
                              bottomClearance: showBottomNav
                                  ? kWorkspaceMobileBottomNavClearance +
                                        bottomInset
                                  : 0.0,
                              child: Stack(
                                fit: StackFit.expand,
                                children: <Widget>[
                                  Positioned(
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    bottom: contentBottomInset,
                                    child: MediaQuery.removePadding(
                                      context: context,
                                      removeBottom:
                                          showBottomNav && !overlayContent,
                                      child: routeContent!,
                                    ),
                                  ),
                                  Positioned(
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    child: ClipRect(
                                      child: AnimatedSize(
                                        duration: KbMotion.fastOf(context),
                                        curve: KbMotion.curve,
                                        alignment: Alignment.bottomCenter,
                                        child: showBottomNav
                                            ? WorkspaceMobileBottomNav(
                                                key: const ValueKey(
                                                  'mobile-bottom-nav',
                                                ),
                                                currentPath: path,
                                                captureCount:
                                                    _captureCount.value,
                                                agentHasAttention:
                                                    _agentHasAttention.value,
                                                trailingAction: _mobileNavSlot
                                                    .trailingActionFor(path),
                                                // Never blur over active EditorView.
                                                enableBlur: !editingDocument,
                                                showBottomScrim: overlayContent,
                                                onSelect: (target) => unawaited(
                                                  _navigate(target),
                                                ),
                                                onSearch: _search,
                                              )
                                            : const SizedBox(
                                                width: double.infinity,
                                                height: 0,
                                              ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                      ),
                      builder: (context, panelContent) {
                        final forceHidden = _sidebarSlot.isForceHiddenFor(path);
                        return WorkspaceSidebarFrame(
                          key: const ValueKey('workspace-sidebar-frame'),
                          hidden: _sidebarHidden.value || forceHidden,
                          onExpandSidebar: forceHidden ? null : _toggleSidebar,
                          contentKey: const ValueKey('workspace-content'),
                          sidebar: Column(
                            children: <Widget>[
                              ValueListenableBuilder<int>(
                                valueListenable: _captureCount,
                                builder: (context, captureCount, _) =>
                                    _sidebarHeader(
                                      path,
                                      homeSelected: homeActive,
                                      captureCount: captureCount,
                                    ),
                              ),
                              Expanded(
                                child: ListenableBuilder(
                                  listenable: _sidebarSlot,
                                  builder: (context, _) =>
                                      _sidebarSlot.buildFor(context, path),
                                ),
                              ),
                              ListenableBuilder(
                                listenable: _sidebarFooterListenable,
                                builder: (context, _) => _sidebarFooter(path),
                              ),
                            ],
                          ),
                          content: panelContent!,
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );

    if (!Platform.isMacOS) return scaffold;

    return _buildMacMenuBar(path: path, child: scaffold);
  }

  Widget _buildMacMenuBar({required String path, required Widget child}) {
    return PlatformMenuBar(
      menus: [
        PlatformMenu(
          label: 'DontsKb',
          menus: [
            PlatformMenuItem(label: '快速收集', onSelected: _quickCapture),
            PlatformMenuItem(
              label: '设置',
              onSelected: () => _navigate('/settings'),
            ),
            PlatformMenuItem(label: '退出登录', onSelected: _signOut),
            PlatformMenuItem(
              label: '检查更新…',
              onSelected: () => _DontsKbAppState._lifecycle.invokeMethod<void>(
                'checkForUpdates',
              ),
            ),
            if (PlatformProvidedMenuItem.hasMenu(
              PlatformProvidedMenuItemType.quit,
            ))
              const PlatformProvidedMenuItem(
                type: PlatformProvidedMenuItemType.quit,
              ),
          ],
        ),
        PlatformMenu(
          label: '导航',
          menus: [
            PlatformMenuItem(
              label: '搜索或执行命令',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.keyK,
                meta: true,
              ),
              onSelected: _search,
            ),
            PlatformMenuItem(
              label: '切换侧栏',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.backslash,
                meta: true,
              ),
              onSelected: _toggleSidebar,
            ),
            PlatformMenuItem(
              label: '新建页面…',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.keyN,
                meta: true,
                alt: true,
              ),
              onSelected: () =>
                  _runDocumentCommand(DocumentWorkspaceCommand.create),
            ),
            PlatformMenuItem(
              label: '键盘快捷键',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.slash,
                meta: true,
              ),
              onSelected: _showShortcuts,
            ),
            for (final (route, label, _, _) in workspacePrimarySections)
              PlatformMenuItem(
                label: label,
                onSelected: () => _navigate(route),
              ),
            PlatformMenuItem(
              label: '博客管理',
              onSelected: () => _navigate('/blog'),
            ),
          ],
        ),
        if (path == '/documents' &&
            _router.routeInformationProvider.value.uri.queryParameters
                .containsKey('id'))
          PlatformMenu(
            label: '编辑',
            menus: [
              PlatformMenuItem(
                label: '查找与替换…',
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyF,
                  meta: true,
                ),
                onSelected: () => _documents.currentState?.openFindReplace(),
              ),
              PlatformMenuItem(
                label: '切换专注模式',
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyF,
                  meta: true,
                  shift: true,
                ),
                onSelected: () => _documents.currentState?.toggleFocusMode(),
              ),
            ],
          ),
      ],
      child: child,
    );
  }
}
