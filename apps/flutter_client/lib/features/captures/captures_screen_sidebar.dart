part of 'captures_screen.dart';

extension _CapturesScreenSidebar on CapturesScreenState {
  KeyEventResult _captureKeys(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent ||
        !(ModalRoute.of(context)?.isCurrent ?? true)) {
      return KeyEventResult.ignored;
    }
    final keyboard = HardwareKeyboard.instance;
    if (keyboard.isAltPressed || keyboard.isShiftPressed) {
      return KeyEventResult.ignored;
    }
    if ([
      quickText,
      _composer.tagInput,
      _inbox.search,
      _inbox.tagFilter,
      entry,
      tag,
      _detailEditor.title,
    ].any(CaptureDetailEditor.isComposing)) {
      return KeyEventResult.ignored;
    }
    final key = event.logicalKey;
    final current = detail;
    if (keyboard.isMetaPressed || keyboard.isControlPressed) {
      if (key == LogicalKeyboardKey.keyJ &&
          current != null &&
          current['trashedAt'] == null &&
          !busy) {
        widget.onOpenAgent([current['id'] as String]);
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    if (key == LogicalKeyboardKey.enter ||
        key == LogicalKeyboardKey.numpadEnter) {
      if (_detailEditor.titleFocus.hasPrimaryFocus) {
        _detailEditor.commitTitle();
        return KeyEventResult.handled;
      }
      if (_detailEditor.tagFocus.hasPrimaryFocus) {
        unawaited(_addDetailTag(tag.text));
        return KeyEventResult.handled;
      }
    }
    final focus = FocusManager.instance.primaryFocus?.context;
    if (focus?.widget is EditableText ||
        focus?.findAncestorWidgetOfExactType<EditableText>() != null) {
      return KeyEventResult.ignored;
    }
    if (key == LogicalKeyboardKey.keyN && !quickSaving) {
      quickFocus.requestFocus();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.escape &&
        _selectedId == null &&
        _inbox.selectedIds.isNotEmpty) {
      _inbox.clearSelection();
      return KeyEventResult.handled;
    }
    if (_selectedId == null || busy || widget.agentOpen?.call() == true) {
      return KeyEventResult.ignored;
    }
    if (key == LogicalKeyboardKey.escape) {
      unawaited(_closeDetail());
      return KeyEventResult.handled;
    }
    final offset = switch (key) {
      LogicalKeyboardKey.keyJ || LogicalKeyboardKey.arrowRight => 1,
      LogicalKeyboardKey.keyK || LogicalKeyboardKey.arrowLeft => -1,
      _ => null,
    };
    final id = offset == null ? null : _neighbour(offset);
    if (id != null) {
      unawaited(select(id));
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _syncMobileNavSlot({
    required bool showTrailingFab,
    required bool hideBottomNav,
  }) {
    final mobileSlot = _mobileNavSlot;
    if (mobileSlot == null) return;
    final signature = (showTrailingFab, hideBottomNav);
    if (_lastMobileNavSignature == signature) return;
    _lastMobileNavSignature = signature;
    mobileSlot.bind(
      '/captures',
      _mobileNavOwner,
      overlayContent: true,
      hideBottomNav: hideBottomNav,
      trailingAction: showTrailingFab
          ? WorkspaceMobileTrailingAction(
              key: const ValueKey('mobile-quick-capture-fab'),
              icon: LucideIcons.plus,
              tooltip: '随手记',
              glow: true,
              onPressed: createDialog,
            )
          : null,
    );
  }

  void _refreshSidebar() {
    if (!_hasSidebarSlot) return;
    unawaited(_loadCaptureCounts());
    unawaited(_loadCaptureTags());
  }

  Future<void> _loadCaptureCounts() async {
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    final request = ++_statsRequest;
    try {
      final stats = await repo.stats();
      if (mounted &&
          request == _statsRequest &&
          widget.authenticatedScope?.call() == scope) {
        _sidebarRevision++;
        _setState(() => _captureCounts = (scope, stats));
        _syncSidebarSlot();
        widget.onCaptureCountChanged?.call(stats['total'] ?? 0);
      }
    } catch (_) {
      // Filters are available even if the count request fails.
    }
  }

  void _onTagFocus() {
    if (_detailEditor.tagFocus.hasFocus) unawaited(_loadCaptureTags());
  }

  Future<void> _loadCaptureTags() async {
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    final request = ++_tagRequest;
    try {
      final tags = await repo.listTags();
      if (mounted &&
          request == _tagRequest &&
          widget.authenticatedScope?.call() == scope) {
        _sidebarRevision++;
        _setState(() => _tagCatalog = (scope, tags));
        _syncSidebarSlot();
      }
    } catch (_) {
      // Entering a tag remains available when suggestions cannot be loaded.
    }
  }

  Future<void> _changeSidebarFilter({
    String? nextView,
    String? nextKind,
    String? nextTag,
  }) async {
    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
    if (_changingSidebar ||
        busy ||
        entrySaving ||
        quickSaving ||
        quickReading) {
      return;
    }
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    _setState(() => _changingSidebar = true);
    _syncSidebarSlot();
    try {
      if (detail != null && !await _detailEditor.allowDeparture()) return;
      if (!mounted || widget.authenticatedScope?.call() != scope) return;
      if (_selectedId != null) _clearDetail();
      widget.onCloseAgent?.call();
      _inbox.setFilters(
        view: nextView,
        kind: nextKind,
        tag: nextTag,
        clearSelection: true,
      );
    } finally {
      if (mounted) {
        _setState(() => _changingSidebar = false);
        _syncSidebarSlot();
      }
    }
  }

  void _refreshSidebarAfterCardChange(
    Map<String, dynamic> before,
    Map<String, dynamic> fresh,
  ) {
    if (!_hasSidebarSlot) return;
    final tags = _captureTagNames(fresh);
    final oldTags = _captureTagNames(before);
    final inventoryChanged = [
      'pinned',
      'archived',
      'trashedAt',
    ].any((key) => before[key] != fresh[key]);
    if (inventoryChanged ||
        tags.length != oldTags.length ||
        !tags.containsAll(oldTags)) {
      if (!(_sidebarRefresh?.isActive ?? false)) {
        _sidebarRefresh = Timer(
          const Duration(milliseconds: 150),
          _refreshSidebar,
        );
      }
    }
  }

  List<CaptureTagSummary> get _scopedTags {
    final catalog = _tagCatalog;
    final scope = widget.authenticatedScope?.call();
    if (catalog == null || catalog.$1 != scope) return const [];
    return catalog.$2;
  }

  Widget _buildCaptureSidebar(BuildContext sidebarContext) {
    final scope = widget.authenticatedScope?.call();
    final stats = _captureCounts;
    final enabled = _sidebarFiltersEnabled;
    return CaptureSidebar(
      key: const ValueKey('captures-sidebar-context'),
      view: _inbox.view,
      kind: _inbox.kind,
      tag: _inbox.tagFilter.text,
      counts: stats != null && stats.$1 == scope ? stats.$2 : const {},
      tags: _scopedTags,
      onView: enabled
          ? (value) {
              WorkspaceMobileDrawerScope.maybeOf(sidebarContext)?.closeDrawer();
              unawaited(
                _changeSidebarFilter(
                  nextView: value,
                  nextKind: '',
                  nextTag: '',
                ),
              );
            }
          : null,
      onKind: enabled
          ? (value) {
              WorkspaceMobileDrawerScope.maybeOf(sidebarContext)?.closeDrawer();
              unawaited(_changeSidebarFilter(nextKind: value));
            }
          : null,
      onTag: enabled
          ? (value) {
              WorkspaceMobileDrawerScope.maybeOf(sidebarContext)?.closeDrawer();
              unawaited(_changeSidebarFilter(nextTag: value));
            }
          : null,
    );
  }

  void _syncSidebarSlot() {
    final slot = _sidebarSlot;
    if (slot == null) return;
    slot.bind(
      '/captures',
      _sidebarSlotOwner,
      builder: _buildCaptureSidebar,
      signature: (
        _sidebarRevision,
        _inbox.view,
        _inbox.kind,
        _inbox.tagFilter.text,
        _sidebarFiltersEnabled,
      ),
    );
  }
}
