part of 'agent_screen.dart';

extension _AgentScreenActions on _AgentScreenState {
  Future<void> _openInitialConversation(String id) async {
    if (!await _navigation.select(id) && mounted && vm.id == null) {
      _navigation.activateDraft();
    }
  }

  List<String> get _effectiveCaptureIds {
    final seen = <String>{};
    return [
      if (widget.captureId case final id? when id.isNotEmpty)
        if (seen.add(id)) id,
      for (final id in widget.captureIds)
        if (id.isNotEmpty && seen.add(id)) id,
    ];
  }

  String? get _singleCaptureId {
    final ids = _effectiveCaptureIds;
    return ids.length == 1 ? ids.single : null;
  }

  void _seedInitialCaptures() {
    final ids = _effectiveCaptureIds;
    if (ids.length <= 1) return;
    final owner = _navigation.account();
    for (final id in ids.take(5)) {
      _draft.captures.putIfAbsent(id, () => '收集卡片');
      unawaited(_loadInitialCaptureTitle(id, owner));
    }
  }

  Future<void> _loadInitialCaptureTitle(String id, Object? owner) async {
    try {
      final raw = await widget.api.get(
        '/api/v1/captures/${Uri.encodeComponent(id)}',
      );
      if (!mounted ||
          _navigation.account() != owner ||
          vm.id != null ||
          !_draft.captures.containsKey(id)) {
        return;
      }
      final card = agentMap(raw);
      if (card.isEmpty) return;
      final title =
          '${card['displayTitle'] ?? card['title'] ?? card['rawText'] ?? ''}'
              .trim();
      if (title.isEmpty || _draft.captures[id] == title) return;
      _updateState(() => _draft.captures[id] = title);
    } catch (_) {
      // Keep fallback label when capture metadata fetch fails.
    }
  }

  void _setLocation(AgentLocation location) {
    if (!mounted) return;
    _updateState(() => _location = location);
    _syncSidebarSlot();
    if (widget.location != location) widget.onLocationChanged?.call(location);
  }

  Future<void> _go(AgentLocation location) async {
    final transition = ++_transition;
    bool accepted = true;
    if (location.view == AgentView.conversation &&
        location.conversation != null) {
      accepted = await _navigation.select(location.conversation!);
    } else if (location.view == AgentView.draft ||
        location.view == AgentView.home) {
      accepted = _navigation.startNew();
    }
    if (!mounted || transition != _transition) return;
    if (!accepted) {
      if (widget.location != _location) {
        widget.onLocationChanged?.call(_location);
      }
      return;
    }
    _composer.dismissQuickMenu();
    FocusManager.instance.primaryFocus?.unfocus();
    _setLocation(location);
    if (_composesNew) _focusNewComposer();
  }

  void _focusNewComposer() {
    if (widget.onClose != null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_composesNew) return;
      final isTouchOrCompact =
          agentIsTouchMobile(context, isMobileOverride: widget.isMobile) ||
          agentIsCompactMobile(context, isMobileOverride: widget.isMobile);
      if (!isTouchOrCompact && _desktopInput) {
        _composer.focus.requestFocus();
      }
    });
  }

  bool get _desktopInput => const {
    TargetPlatform.macOS,
    TargetPlatform.windows,
    TargetPlatform.linux,
  }.contains(Theme.of(context).platform);

  void _openScheduledTask(String id) {
    if (vm.id case final conversation?) {
      unawaited(
        _go(
          agentLocation(
            AgentView.conversation,
            conversation: conversation,
            task: id,
          ),
        ),
      );
    }
  }

  void _selectConversation(String id) =>
      unawaited(_go(agentLocation(AgentView.conversation, conversation: id)));

  void _newDraft() {
    final hasPresetContext =
        widget.documentId != null || _effectiveCaptureIds.isNotEmpty;
    final mobileStandalone =
        widget.onClose == null &&
        (agentIsCompactMobile(context, isMobileOverride: widget.isMobile) ||
            agentIsTouchMobile(context, isMobileOverride: widget.isMobile));
    if (mobileStandalone && !hasPresetContext) {
      unawaited(_go(agentLocation(AgentView.home)));
      return;
    }
    unawaited(_go(agentLocation(AgentView.draft)));
  }

  void _scheduleWorkflow() {
    final workflow = widget.workflow;
    if (workflow == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(workflow, widget.workflow)) {
        _composerRequests.selectWorkflow(workflow);
      }
    });
  }

  void _showNotice(String message) => showKbToast(context, message);

  void _scheduleExcerpt() {
    final excerpt = widget.excerpt;
    if (excerpt == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(widget.excerpt, excerpt)) {
        _composerRequests.attachExcerpt(excerpt);
      }
    });
  }

  Future<void> _renameConversation(BuildContext context) async {
    final id = vm.id;
    final owner = widget.authenticatedScope?.call();
    if (id == null || !_navigation.matchesScope(id, owner)) return;
    await showAgentConversationTitleDialog(
      context,
      title: '${vm.snapshot?.conversation['title'] ?? ''}',
      save: (title) async {
        if (!_navigation.matchesScope(id, owner)) {
          throw StateError('会话已切换');
        }
        await vm.renameConversation(id, title);
      },
    );
  }

  Future<Map<String, dynamic>?> _compactConversation({String? instruction}) {
    final id = vm.id;
    final owner = widget.authenticatedScope?.call();
    if (id == null || !_navigation.matchesScope(id, owner)) {
      throw StateError('会话已切换');
    }
    return vm.compactConversation(instruction: instruction);
  }

  Widget _buildSidebarWidget({
    Widget? header,
    Widget? footer,
    bool? touchMode,
  }) => AgentConversationList(
    key: const ValueKey('agent-sidebar-context'),
    conversations: vm.conversations,
    loading: vm.loadingConversations,
    selectedId: _overview ? null : vm.id,
    searchController: _navigation.search,
    expandedGroups: _navigation.expandedGroups,
    collapsedSearchGroups: _navigation.collapsedSearchGroups,
    touchMode: touchMode,
    onCreateConversation: _newDraft,
    onSelectConversation: _selectConversation,
    onSchedules: () => _go(agentLocation(AgentView.schedules)),
    onSettings: () => unawaited(_openSettings()),
    schedulesSelected:
        _location.view == AgentView.schedules ||
        _location.view == AgentView.runs,
    onLocateAttention: _locateAttention,
    onSearchChanged: _navigation.searchChanged,
    onToggleGroup: _navigation.toggleGroup,
    header: header,
    footer: footer,
  );

  void _syncSidebarSlot({bool force = false}) {
    final slot = _sidebarSlot;
    if (slot == null || widget.onClose != null) return;
    final fingerprint = computeAgentSidebarFingerprint(
      conversations: vm.conversations,
      loadingConversations: vm.loadingConversations,
      selectedId: _overview ? null : vm.id,
      view: _location.view,
      searchText: _navigation.search.text,
      expandedGroups: _navigation.expandedGroups,
      collapsedSearchGroups: _navigation.collapsedSearchGroups,
    );
    if (!force && fingerprint == _lastSidebarFingerprint) return;
    _lastSidebarFingerprint = fingerprint;
    _sidebarRevision++;
    slot.bind(
      '/agent',
      _sidebarSlotOwner,
      builder: (_) => _buildSidebarWidget(),
      signature: _sidebarRevision,
    );
  }

  bool _canExpandToFullPage(BuildContext context) =>
      widget.onOpenFullPage != null || GoRouter.maybeOf(context) != null;

  void _expandToFullPage(BuildContext context) {
    if (widget.onOpenFullPage case final open?) {
      open();
      return;
    }
    final router = GoRouter.maybeOf(context);
    if (router == null) return;
    final query = <String, dynamic>{
      if (vm.id != null) 'conversation': vm.id! else 'view': 'new',
      if (widget.documentId != null) 'document': widget.documentId!,
      if (_effectiveCaptureIds.isNotEmpty) 'capture': _effectiveCaptureIds,
    };
    widget.onClose?.call();
    router.go(
      Uri(
        path: '/agent',
        queryParameters: query.isEmpty ? null : query,
      ).toString(),
    );
  }

  void _openSchedulesFromOverview() {
    if (widget.onClose != null) {
      final router = GoRouter.maybeOf(context);
      if (router != null) {
        widget.onClose?.call();
        router.go(agentLocationPath(agentLocation(AgentView.schedules)));
        return;
      }
    }
    unawaited(_go(agentLocation(AgentView.schedules)));
  }

  Future<void> _openSettings({AgentSettingsTab? initialTab}) async {
    if (initialTab == AgentSettingsTab.connections) {
      if (widget.onOpenSettingsSection case final openSection?) {
        await openSection(vm.id, 'connections');
      } else {
        await showKbDialog<void>(
          context: context,
          builder: (_) => AgentSettings(
            api: widget.api,
            conversationId: vm.id,
            initialTab: AgentSettingsTab.connections,
          ),
        );
      }
    } else if (initialTab == AgentSettingsTab.skills) {
      if (widget.onOpenSettingsSection case final openSection?) {
        await openSection(vm.id, 'agent');
      } else if (widget.onOpenSettings case final open?) {
        await open(vm.id);
      } else {
        await showKbDialog<void>(
          context: context,
          builder: (_) => AgentSettings(
            api: widget.api,
            conversationId: vm.id,
            initialTab: AgentSettingsTab.skills,
          ),
        );
      }
    } else if (initialTab == AgentSettingsTab.memory) {
      if (widget.onOpenSettingsSection case final openSection?) {
        await openSection(vm.id, 'memory');
      } else if (widget.onOpenSettings case final open?) {
        await open(vm.id);
      } else {
        await showKbDialog<void>(
          context: context,
          builder: (_) => AgentSettings(
            api: widget.api,
            conversationId: vm.id,
            initialTab: AgentSettingsTab.memory,
          ),
        );
      }
    } else if (widget.onOpenSettings case final open?) {
      await open(vm.id);
    } else {
      await showKbDialog<void>(
        context: context,
        builder: (_) => AgentSettings(api: widget.api, conversationId: vm.id),
      );
    }
    _composer.invalidateSkillCache();
    unawaited(vm.loadApprovalSettings());
    if (mounted && vm.id != null) vm.loadModels();
  }

  void _closeWorkspace({bool restoreComposer = false}) {
    _workspacePane.close();
    if (restoreComposer) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && !_workspacePane.isOpen) _composer.focus.requestFocus();
      });
    }
  }

  void _scrollToTask(String taskId) {
    final queued = agentWaitingQueue(vm.snapshot?.tasks ?? const []);
    final index = queued.indexWhere((task) => task['id'] == taskId);
    if (index < 0 || !_queueScroll.hasClients) {
      _streamController.scrollToTask(taskId);
      return;
    }
    final max = _queueScroll.position.maxScrollExtent;
    _queueScroll.jumpTo(
      (index * AgentWaitingQueue.rowHeight(context)).clamp(0.0, max),
    );
  }

  Future<void> _locateAttention(
    String conversationId,
    Map<String, dynamic> target,
  ) async {
    await _go(
      agentLocation(AgentView.conversation, conversation: conversationId),
    );
    if (mounted && vm.id == conversationId) {
      await _references.locateAttention(context, conversationId, target);
    }
  }

  Future<void> _openHistory() async {
    final owner = _navigation.account();
    final selection = await showAgentConversationHistory(context, vm);
    if (!mounted || selection == null || owner != _navigation.account()) return;
    if (selection.id == null) {
      _newDraft();
    } else if (selection.attention case final target?) {
      await _locateAttention(selection.id!, target);
    } else {
      _selectConversation(selection.id!);
    }
  }

  Future<void> _openDelegatedTask(String taskId, String childId) async {
    if (vm.id == null) return;
    if (widget.onClose == null) {
      _workspacePane.openDelegatedTask(taskId, childId);
      return;
    }
    await _openTaskWorkspace(
      taskId,
      tab: AgentWorkspaceTab.subagents,
      delegatedTaskId: childId,
    );
  }

  void _prefillDelegatedPrompt(String prompt, {bool closeModal = false}) {
    final value = _draft.input.value;
    if (!_navigation.editingCurrentDraft ||
        (value.composing.isValid && !value.composing.isCollapsed)) {
      _showNotice('请先完成当前输入，再填入草稿。');
      return;
    }
    final existing = value.text.trim();
    final text = existing.isEmpty || existing == prompt
        ? prompt
        : '${value.text}\n\n$prompt';
    if ((_draft.excerpt?.quoteWith(text) ?? text).trim().length >
        agentGoalLimit) {
      _showNotice('填入内容会超过 18,000 字符上限，请缩短草稿。原稿已保留。');
      return;
    }
    _draft.input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    if (closeModal) {
      _closeWorkspace(restoreComposer: true);
    } else {
      _composer.focus.requestFocus();
    }
    _refresh();
  }

  void _retryLocalMessage(String operationId) {
    unawaited(vm.retryPendingSubmission(operationId));
  }

  Future<void> _discardLocalMessage(String operationId) async {
    await _submission.discardLocalSubmission(operationId);
    _refresh();
  }

  Future<void> _editLocalMessage(String operationId) async {
    final conversation = vm.id;
    final owner = _navigation.account();
    if (_draft.input.text.trim().isNotEmpty) {
      final confirmed = await showKbDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('覆盖当前草稿？'),
          content: const Text('当前输入框已有未发送草稿，是否用这条消息覆盖？'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('覆盖'),
            ),
          ],
        ),
      );
      if (confirmed != true ||
          !mounted ||
          !_navigation.matchesScope(conversation, owner)) {
        return;
      }
    }
    await _submission.editLocalSubmission(operationId);
    _refresh();
  }
}
