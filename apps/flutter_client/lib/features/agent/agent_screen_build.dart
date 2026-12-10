part of 'agent_screen.dart';

extension _AgentScreenBuild on _AgentScreenState {
  Widget _buildWorkspace(BuildContext context) {
    final compact = agentIsCompactMobile(
      context,
      isMobileOverride: widget.isMobile,
    );
    final foldableWide =
        widget.onClose == null &&
        agentIsFoldableWide(context, isMobileOverride: widget.isMobile);
    final usesShellSidebar = !foldableWide && _usesShellSidebarSlot;
    final outerCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final sidebarVisible =
        !compact &&
        !usesShellSidebar &&
        (foldableWide || !widget.hideSidebar) &&
        showHistory;
    final unifiedSidebar =
        !foldableWide &&
        (usesShellSidebar || (!compact && widget.sidebarHeader != null));

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 700;
        final historyWidth = sidebarVisible
            ? (foldableWide
                  ? kAgentFoldableSidebarWidth
                  : unifiedSidebar
                  ? kWorkspaceSidebarDefaultWidth
                  : (narrow ? 196.0 : 220.0))
            : 0.0;
        final pane = _workspacePane.layout(
          constraints.maxWidth,
          historyWidth,
          standalone: widget.onClose == null,
        );
        final fullScreen = _workspacePane.fullScreen;
        final docked = pane.docked && !fullScreen;
        final paneWidth = fullScreen ? constraints.maxWidth : pane.width;
        final scope = _workspacePane.scope;
        final selection =
            _navigation.matchesScope(scope.conversation, scope.owner)
            ? pane.selection
            : null;
        final taskId = _overview ? null : selection?.taskId;
        final modal = taskId != null && !docked;
        final snapshot = vm.streamSnapshot;
        final focusTask = _location.task;
        final selectedTask = snapshot?.tasks
            .where(
              (task) => task['id'] == focusTask && !isAgentTaskSuperseded(task),
            )
            .firstOrNull;
        final streamSnapshot = buildAgentStreamSnapshot(snapshot, focusTask);
        final streamConversation = vm.id;
        final streamOwner = _navigation.account();
        final queue = vm.hasCurrentConversation && !_navigation.switching
            ? agentWaitingQueue(vm.snapshot!.tasks)
            : const <Map<String, dynamic>>[];
        final showComposer = focusTask == null;
        final home =
            _location.view == AgentView.home &&
            vm.uncreatedMessage == null &&
            vm.id == null &&
            !_navigation.switching;
        final currentSnapshot = vm.snapshot;
        final hasConversationContent =
            currentSnapshot != null &&
            (currentSnapshot.tasks.isNotEmpty ||
                currentSnapshot.messages.isNotEmpty);
        final effectiveViewportWidth = usesShellSidebar
            ? MediaQuery.sizeOf(context).width
            : constraints.maxWidth;
        final canDockOverviewRail = canDockAgentOverviewRail(
          standalone: widget.onClose == null,
          compact: compact,
          isOverviewRoute: _overview,
          isHome: home,
          hasConversationContent: hasConversationContent,
          workspaceOpen: taskId != null,
          effectiveViewportWidth: effectiveViewportWidth,
          availableBodyWidth: constraints.maxWidth - historyWidth,
        );
        final overviewRailVisible =
            canDockOverviewRail && !_overviewRailCollapsed;
        final splitWithWorkspace = taskId != null;
        final mainColumnMaxWidth = resolveAgentMainColumnMaxWidth(
          rightPanelOpen: splitWithWorkspace,
        );
        final waitingQueueMaxWidth = splitWithWorkspace
            ? kAgentWaitingQueueSplitMaxWidth
            : kAgentWaitingQueueWideMaxWidth;
        final overviewSummary = (!home && !_overview)
            ? AgentOverviewSummary.fromTasks(
                currentSnapshot?.tasks ?? const <Map<String, dynamic>>[],
                cachedWorkspaces: _cachedWorkspaces,
                approvalMode: vm.approvalMode,
                schedulesCount: vm.schedules?.count ?? 0,
              )
            : null;
        final activeSubagent =
            selection != null &&
                selection.tab == AgentWorkspaceTab.subagents &&
                selection.delegatedTaskId != null
            ? (taskId: selection.taskId, childId: selection.delegatedTaskId!)
            : null;
        void openReview(String targetTaskId, String proposalId) => unawaited(
          _openTaskWorkspace(
            targetTaskId,
            tab: AgentWorkspaceTab.outputs,
            proposalId: proposalId,
          ),
        );
        void locatePendingOther(String targetTaskId, String _) =>
            _scrollToTask(targetTaskId);
        void openOutputsOrFiles(
          String targetTaskId, {
          required bool openOutputs,
        }) => unawaited(
          _openTaskWorkspace(
            targetTaskId,
            tab: openOutputs
                ? AgentWorkspaceTab.outputs
                : AgentWorkspaceTab.files,
          ),
        );
        void openTerminal(String targetTaskId) => unawaited(
          _openTaskWorkspace(targetTaskId, tab: AgentWorkspaceTab.terminal),
        );
        void openTrace(String targetTaskId) => unawaited(
          _openTaskWorkspace(targetTaskId, tab: AgentWorkspaceTab.trace),
        );
        void openSubagent(String targetTaskId, String childId) =>
            unawaited(_openDelegatedTask(targetTaskId, childId));
        void openSkills() =>
            unawaited(_openSettings(initialTab: AgentSettingsTab.skills));
        void openConnections() =>
            unawaited(_openSettings(initialTab: AgentSettingsTab.connections));

        final mainColumn = AgentScreenMainColumn(
          api: widget.api,
          vm: vm,
          location: _location,
          constraints: constraints,
          compact: compact,
          usesShellSidebar: usesShellSidebar,
          outerCollapsed: outerCollapsed,
          hideSidebar: widget.hideSidebar,
          sidebarVisible: sidebarVisible,
          unifiedSidebar: unifiedSidebar,
          heroEmpty: _isStandaloneHeroEmpty,
          workspaceOpen: taskId != null,
          overviewSummary: overviewSummary,
          overviewDockedMode: canDockOverviewRail,
          overviewDockedOpen: overviewRailVisible,
          onToggleOverviewRail: canDockOverviewRail
              ? _toggleOverviewRail
              : null,
          mainColumnMaxWidth: mainColumnMaxWidth,
          waitingQueueMaxWidth: waitingQueueMaxWidth,
          cachedWorkspaces: _cachedWorkspaces,
          selection: selection,
          streamSnapshot: streamSnapshot,
          selectedTask: selectedTask,
          focusTask: focusTask,
          queue: queue,
          queueScroll: _queueScroll,
          streamController: _streamController,
          composerKey: _composerKey,
          showComposer: showComposer,
          home: home,
          desktopHomeComposer: home && !compact && showComposer,
          switching: _navigation.switching,
          loadingConversationId: _navigation.loadingConversationId,
          forking: _navigation.forking,
          hasPendingSubmission:
              vm.hasUnresolvedSubmission || _submission.preparing,
          canChooseSendMode: _composer.canChooseSendMode,
          canExpandToFullPage: _canExpandToFullPage(context),
          hasCloseButton: widget.onClose != null,
          onNavigate: _go,
          onOpenHistory: _openHistory,
          onToggleSidebar: () => _updateState(() => showHistory = !showHistory),
          onOpenReview: openReview,
          onLocatePendingOther: locatePendingOther,
          onOpenOutputsOrFiles: openOutputsOrFiles,
          onOpenTerminal: openTerminal,
          onOpenTrace: openTrace,
          onOpenSubagent: openSubagent,
          onOpenSkills: openSkills,
          onOpenConnections: openConnections,
          onOpenSchedules: _openSchedulesFromOverview,
          onCloseWorkspace: _closeWorkspace,
          onSelectConversation: _selectConversation,
          onRenameConversation:
              vm.hasCurrentConversation && !_navigation.switching
              ? () => _renameConversation(context)
              : null,
          onCompactConversation:
              vm.hasCurrentConversation && !_navigation.switching
              ? _compactConversation
              : null,
          onCreateConversation: _newDraft,
          onSettings: _openSettings,
          onOpenMemorySettings: () =>
              unawaited(_openSettings(initialTab: AgentSettingsTab.memory)),
          onExpand: () => _expandToFullPage(context),
          onClose: widget.onClose,
          onLocateAttention: _locateAttention,
          mobileTopBar: widget.mobileTopBar,
          onFillPrompt: _composer.fillPrompt,
          onFork:
              streamConversation == null ||
                  !_navigation.matchesScope(streamConversation, streamOwner)
              ? null
              : (anchor) async {
                  final before = _transition;
                  await _navigation.fork(
                    streamConversation,
                    streamOwner,
                    anchor,
                  );
                  if (mounted &&
                      before == _transition &&
                      vm.id != null &&
                      vm.id != streamConversation) {
                    _setLocation(
                      agentLocation(
                        AgentView.conversation,
                        conversation: vm.id,
                      ),
                    );
                  }
                },
          onScheduledTask: _openScheduledTask,
          onOpenWorkRef: _openWorkRef,
          onOpenWorkspaceOutput: (targetTaskId, output) => unawaited(
            _openTaskWorkspace(
              targetTaskId,
              outputId: output['id'] as String,
              outputVersion: workspaceOutputVersion(output),
            ),
          ),
          onOpenSentReference: (ref) => _references.openSent(context, ref),
          onShowMaterial: _showMaterial,
          onEditQueuedGoal: _editQueuedGoal,
          onRetryLocalMessage: _retryLocalMessage,
          onEditLocalMessage: (opId) => unawaited(_editLocalMessage(opId)),
          onDiscardLocalMessage: (opId) =>
              unawaited(_discardLocalMessage(opId)),
          editingTaskId: _draft.replaceTask?.taskId,
          onEditLatestTask:
              streamConversation == null ||
                  !_navigation.matchesScope(streamConversation, streamOwner)
              ? null
              : _startReplaceLatestTask,
          buildDraftStart: _draftStart,
          buildComposer: _buildComposer,
          buildRun: _buildRun,
        );

        final mainStage = Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Expanded(child: mainColumn),
            KbAnimatedSideCard(
              open: overviewRailVisible && overviewSummary != null,
              width: kAgentDockedOverviewOuterWidth,
              child: overviewSummary == null
                  ? null
                  : AgentDockedOverviewRail(
                      key: const ValueKey('agent-docked-overview-rail'),
                      summary: overviewSummary,
                      activeSubagent: activeSubagent,
                      onCollapse: () => _setOverviewRailCollapsed(true),
                      onOpenReview: openReview,
                      onLocatePendingOther: locatePendingOther,
                      onOpenOutputsOrFiles: openOutputsOrFiles,
                      onOpenTerminal: openTerminal,
                      onOpenTrace: openTrace,
                      onOpenSubagent: openSubagent,
                      onOpenSkills: openSkills,
                      onOpenConnections: openConnections,
                      onOpenSchedules: _openSchedulesFromOverview,
                      onOpenSettings: _openSettings,
                    ),
            ),
          ],
        );

        final conversation = AgentScreenSidebarFrame(
          usesShellSidebar: usesShellSidebar,
          unifiedSidebar: unifiedSidebar,
          sidebarVisible: sidebarVisible,
          narrow: narrow,
          standalone: widget.onClose == null,
          foldableWide: foldableWide,
          preferences: widget.workspacePreferences,
          sidebar: _buildSidebarWidget(
            header: foldableWide ? null : widget.sidebarHeader,
            footer: foldableWide ? null : widget.sidebarFooter,
            touchMode: foldableWide ? true : null,
          ),
          content: ExcludeSemantics(
            excluding: modal,
            child: ExcludeFocus(excluding: modal, child: mainStage),
          ),
        );

        final workspaceStack = AgentScreenWorkspaceOverlay(
          api: widget.api,
          controller: vm,
          pane: _workspacePane,
          paneMaxWidth: pane.maxWidth,
          paneDocked: pane.docked,
          paneWidth: paneWidth,
          historyWidth: historyWidth,
          fullScreen: fullScreen,
          docked: docked,
          modal: modal,
          desktopInput: _desktopInput,
          scope: scope,
          taskId: taskId,
          selection: selection,
          conversation: conversation,
          proposalFlow: _proposalFlow,
          workspaceConversation: scope.conversation,
          workspaceAccount: scope.owner,
          allowArticleActions: _workspaceArticle.canUseOutput,
          articleActionBusy:
              _workspaceArticle.selectingDocument ||
              _workspaceArticle.submitting ||
              _submission.preparing,
          matchesScope: _navigation.matchesScope,
          onReviewProposal: _showProposal,
          onOpenDocument: widget.onOpenDocument,
          onCloseWorkspace: _closeWorkspace,
          onModifyOutput: _composer.selectOutputAsTarget,
          onLocateTask: _scrollToTask,
          onPrefillDelegatedPrompt: _prefillDelegatedPrompt,
          onWorkspaceLoaded: (loadedTaskId, detail) =>
              _updateState(() => _cachedWorkspaces[loadedTaskId] = detail),
          onStageWorkspaceArticle: _stageWorkspaceArticle,
        );

        final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
        final drawerOpen = drawer?.isDrawerOpen == true;
        return ListenableBuilder(
          listenable: _composer.quickListenable,
          child: workspaceStack,
          builder: (context, child) {
            final quickOpen = _composer.isQuickMenuOpen;
            final hasOverlay = quickOpen || modal || drawerOpen;
            return PopScope(
              canPop: !hasOverlay,
              onPopInvokedWithResult: (didPop, _) {
                if (didPop) return;
                if (quickOpen) {
                  _composer.dismissQuickMenu();
                } else if (modal) {
                  if (fullScreen) {
                    _workspacePane.toggleFullScreen();
                  } else {
                    _closeWorkspace(restoreComposer: _desktopInput);
                  }
                } else if (drawerOpen) {
                  drawer!.closeDrawer();
                }
              },
              child: child!,
            );
          },
        );
      },
    );
  }
}
