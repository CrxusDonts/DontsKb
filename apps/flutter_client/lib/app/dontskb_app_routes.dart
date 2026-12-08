part of 'dontskb_app.dart';

extension _DontsKbAppRoutes on _DontsKbAppState {
  GoRouter _createRouter() => GoRouter(
    navigatorKey: _navigator,
    initialLocation: _defaultHomePath,
    refreshListenable: widget.session,
    redirect: (context, state) {
      final login = state.matchedLocation == '/login';
      return widget.session.account == null
          ? (login ? null : '/login')
          : (login ? _defaultHomePath : null);
    },
    routes: [
      GoRoute(
        path: '/login',
        builder: (context, state) => LoginScreen(session: widget.session),
      ),
      GoRoute(
        path: '/tool',
        builder: (context, state) => _toolWorkspace(state.uri),
      ),
      ShellRoute(
        builder: (context, state, content) => _workspace(state.uri, content),
        routes: [
          _workspaceRoute(
            path: '/documents',
            builder: (context, state) {
              if (_documentCommandOnOpen case final pending?) {
                _documentCommandOnOpen = null;
                WidgetsBinding.instance.addPostFrameCallback((_) {
                  if (mounted &&
                      identical(widget.session.account, pending.owner) &&
                      !widget.session.reauthenticationRequired) {
                    unawaited(
                      _documents.currentState?.runWorkspaceCommand(
                        pending.command,
                        title: pending.title,
                      ),
                    );
                  }
                });
              }
              return ListenableBuilder(
                listenable: widget.session,
                builder: (context, _) => DocumentsScreen(
                  key: _documents,
                  api: widget.session.api,
                  authenticatedScope: _authenticatedAccount,
                  workspaceUsername: widget.session.account?.username,
                  onSearchWorkspace: _search,
                  onOpenAgentConversation: (id) => _navigate(
                    _appLocation('/agent', {'conversation': id}),
                    requestedBy: _authenticatedAccount(),
                  ),
                  documentId: state.uri.queryParameters['id'],
                  initialBlockId: state.uri.queryParameters['block'],
                  showAllDocuments: state.uri.queryParameters['view'] == 'all',
                  onShowAllDocuments: () => _navigate('/documents?view=all'),
                  onOpenDocument: _openDocument,
                  onOpenDocumentBlock: (id, block) =>
                      _openDocument(id, blockId: block),
                  onOpenAgent: (id) => _agentContext.value = (
                    path: '/documents',
                    id: id,
                    captureIds: const [],
                    excerpt: null,
                    workflow: null,
                  ),
                  onAskAgentSelection: (id, excerpt) => _agentContext.value = (
                    path: '/documents',
                    id: id,
                    captureIds: const [],
                    excerpt: excerpt,
                    workflow: null,
                  ),
                  onAskAgentDiagram: (workflow) => _agentContext.value = (
                    path: '/documents',
                    id: workflow.documentId,
                    captureIds: const [],
                    excerpt: null,
                    workflow: workflow,
                  ),
                  onOpenBlog: (id) =>
                      _router.go(_appLocation('/blog', {'document': id})),
                  onQuickCapture: _quickCapture,
                  onOpenCaptures: () => _navigate('/captures'),
                  onOpenCapture: _openCaptureResult,
                  onCaptureCountChanged: _updateCaptureCount,
                  isMobile: _isMobile,
                  mobileTopBar: _buildSearchMobileTopBar(),
                  onBack: () => unawaited(_navigate('/documents')),
                ),
              );
            },
          ),
          _workspaceRoute(
            path: '/captures',
            builder: (context, state) {
              if (_captureOnOpen) {
                _captureOnOpen = false;
                WidgetsBinding.instance.addPostFrameCallback(
                  (_) => _captures.currentState?.openQuickCapture(),
                );
              }
              return CapturesScreen(
                key: _captures,
                api: widget.session.api,
                authenticatedScope: _authenticatedAccount,
                onSearchWorkspace: _search,
                agentOpen: () => _agentContext.value?.path == '/captures',
                initialCaptureId: state.uri.queryParameters['id'],
                onOpenDocument: (id) =>
                    _navigate(_appLocation('/documents', {'id': id})),
                onOpenAgent: (ids) {
                  if (ids.isEmpty) return;
                  final panel = _agentContext.value;
                  _agentContext.value =
                      panel?.path == '/captures' &&
                          listEquals(panel?.captureIds, ids)
                      ? null
                      : (
                          path: '/captures',
                          id: ids.join(','),
                          captureIds: List.unmodifiable(ids),
                          excerpt: null,
                          workflow: null,
                        );
                },
                onCloseAgent: () => _agentContext.value = null,
                onCaptureCountChanged: _updateCaptureCount,
                isMobile: _isMobile,
                mobileTopBar: _buildSearchMobileTopBar(),
                onOpenQuickCapture: () => unawaited(_openMobileQuickCapture()),
              );
            },
          ),
          _workspaceRoute(
            path: '/blog',
            builder: (context, state) => BlogScreen(
              key: _blog,
              api: widget.session.api,
              documentId: state.uri.queryParameters['document'],
              onOpenDocument: _openDocument,
            ),
          ),
          _workspaceRoute(
            path: '/settings',
            builder: (context, state) => SettingsScreen(
              key: _settings,
              api: widget.session.api,
              accountPreferences: _preferences,
              onImported: _refreshImportedDocuments,
              onTrashRestored: _refreshRestoredItems,
              initialCategory:
                  SettingsCategory.values
                      .asNameMap()[state.uri.queryParameters['section']] ??
                  SettingsCategory.general,
              initialAgentTab: AgentSettingsTab.values
                  .asNameMap()[state.uri.queryParameters['tab']],
              conversationId: state.uri.queryParameters['conversation'],
              onClose: _router.canPop() ? _router.pop : null,
              onOpenAgent: () => _navigate('/agent'),
              androidUpdaterBridge: widget.androidUpdaterBridge,
              androidUpdateVersion: state.uri.queryParameters['update'],
            ),
          ),
          _workspaceRoute(
            path: '/agent',
            builder: (context, state) => AgentScreen(
              key: ValueKey(widget.session.account?.id),
              location: readAgentLocation(state.uri),
              draftBook: _agentDrafts,
              onLocationChanged: (location) =>
                  _router.go(agentLocationPath(location)),
              api: widget.session.api,
              authenticatedScope: _authenticatedAccount,
              onOpenSettings: _openAgentSettings,
              onOpenSettingsSection: _openAgentSettingsSection,
              documentId: state.uri.queryParameters['document'],
              captureId: switch (state.uri.queryParametersAll['capture']) {
                [final single] => single,
                _ => null,
              },
              captureIds: state.uri.queryParametersAll['capture'] ?? const [],
              onReviewWorkflowDocument: _reviewWorkflowDocument,
              onOpenDocument: (id) =>
                  _navigate(_appLocation('/documents', {'id': id})),
              beforeDocumentWrite: (_) => _canLeave(),
              onBusinessApplied: () => _refreshAfterAgentBusiness(
                documentId: state.uri.queryParameters['document'],
              ),
              onAttentionChanged: _updateAgentAttention,
              isMobile: _isMobile,
              mobileTopBar: _buildAgentMobileTopBar(),
              onOpenQuickCapture: () => unawaited(_openMobileQuickCapture()),
              onOpenCapture: (id) => unawaited(_openCaptureResult(id)),
              onCaptureCreated: _handleAgentCaptureCreated,
            ),
          ),
        ],
      ),
    ],
  );

  // The shell animates the active destination in one live Navigator. Settling
  // the route immediately keeps rapid navigation and reduced motion synchronous.
  GoRoute _workspaceRoute({
    required String path,
    required GoRouterWidgetBuilder builder,
  }) => GoRoute(
    path: path,
    pageBuilder: (context, state) => NoTransitionPage<void>(
      key: state.pageKey,
      name: state.name ?? state.path,
      restorationId: state.pageKey.value,
      arguments: {...state.pathParameters, ...state.uri.queryParameters},
      child: Builder(builder: (context) => builder(context, state)),
    ),
  );

  Widget _toolWorkspace(Uri uri) {
    final params = uri.queryParameters;
    final mode = ToolMode.values.asNameMap()[params['mode']] ?? ToolMode.search;
    return Builder(
      builder: (context) {
        final kb = context.kb;
        return KbAtmosphereScaffold(
          variant: KbAtmosphereVariant.quiet,
          body: SafeArea(
            child: Column(
              children: <Widget>[
                Container(
                  height: kMacTitlebarHeight,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: <Widget>[
                      const WindowDragArea(
                        child: SizedBox(
                          height: kMacTitlebarHeight,
                          child: MacTrafficLightSpacer(),
                        ),
                      ),
                      KbGlassCircleButton(
                        tooltip: '返回工作区',
                        icon: LucideIcons.arrowLeft,
                        size: 34,
                        iconSize: 16,
                        onPressed: () => _navigate(_defaultHomePath),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: WindowDragArea(
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: Text(
                              '工具工作区',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _sessionGate(
                    ToolWorkspace(
                      key: _tool,
                      api: widget.session.api,
                      authenticatedScope: () =>
                          widget.session.reauthenticationRequired
                          ? null
                          : widget.session.account,
                      initialLocation: ToolLocation(
                        mode: mode,
                        query: params['q'] ?? '',
                        documentId: params['documentId'],
                        blockId: params['blockId'],
                      ),
                      onOpenDocumentAgent: (id) =>
                          _navigate(_appLocation('/agent', {'document': id})),
                      onOpenCaptureAgent: (ids) {
                        if (ids.isEmpty) return;
                        _navigate(
                          Uri(
                            path: '/agent',
                            queryParameters: {'capture': ids},
                          ).toString(),
                        );
                      },
                      onLocationChanged: (location) {
                        final current =
                            _router.routeInformationProvider.value.uri;
                        if (current.path != '/tool') return;
                        final next = _appLocation('/tool', {
                          'mode': location.mode.name,
                          if (location.query.isNotEmpty) 'q': location.query,
                          'documentId': ?location.documentId,
                          'blockId': ?location.blockId,
                        });
                        if (current.toString() != next) _router.replace(next);
                      },
                    ),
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
