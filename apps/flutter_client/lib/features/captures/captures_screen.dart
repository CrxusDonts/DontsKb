import 'dart:async';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/platform/pasteboard.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_card_tile.dart';
import 'capture_composer_controller.dart';
import 'capture_detail_editor.dart';
import 'capture_detail_layout.dart';
import 'capture_detail_pane.dart';
import 'capture_detail_requests.dart';
import 'capture_dialogs.dart';
import 'capture_filter_toolbar.dart';
import 'capture_inbox_controller.dart';
import 'capture_inbox_views.dart';
import 'capture_markdown.dart';
import 'capture_mobile_filter_sheet.dart';
import 'capture_models.dart';
import 'capture_quick_bar.dart';
import 'capture_repository.dart';
import 'capture_sidebar.dart';
import 'capture_tags.dart';
import 'capture_widgets.dart';
import 'capture_workbench_chrome.dart';

part 'captures_screen_actions.dart';
part 'captures_screen_sidebar.dart';
part 'captures_screen_workbench.dart';

class CapturesScreen extends StatefulWidget {
  const CapturesScreen({
    super.key,
    required this.api,
    required this.onOpenDocument,
    required this.onOpenAgent,
    this.initialCaptureId,
    this.assetService,
    this.clipboardImage,
    this.authenticatedScope,
    this.agentOpen,
    this.layoutPreferences,
    this.hideSidebar = false,
    this.sidebarHeader,
    this.sidebarFooter,
    this.onCloseAgent,
    this.onCaptureCountChanged,
    this.onSearchWorkspace,
    this.mobileTopBar,
    this.onOpenQuickCapture,
    this.isMobile,
  });

  final ApiClient api;
  final AssetService? assetService;
  final Future<Uint8List?> Function()? clipboardImage;
  final void Function(String) onOpenDocument;
  final void Function(List<String> captureIds) onOpenAgent;
  final String? initialCaptureId;
  final Object? Function()? authenticatedScope;
  final bool Function()? agentOpen;
  final SharedPreferencesAsync? layoutPreferences;
  final bool hideSidebar;
  final Widget? sidebarHeader, sidebarFooter;
  final VoidCallback? onCloseAgent;
  final ValueChanged<int>? onCaptureCountChanged;
  final VoidCallback? onSearchWorkspace;
  final Widget? mobileTopBar;
  final VoidCallback? onOpenQuickCapture;
  final bool? isMobile;

  @override
  CapturesScreenState createState() => CapturesScreenState();
}

class CapturesScreenState extends State<CapturesScreen> {
  late final CaptureRepository repo;
  late final AssetService assets;
  static const _maxCachedAssetBytes = 128;
  final Map<String, Future<Uint8List>> assetReads = {};
  final Map<String, Uint8List> _assetBytes = {};
  (ApiClient, Object?)? _assetCacheScope;

  late final CaptureComposerController _composer;

  TextEditingController get quickText => _composer.text;
  TextEditingController get quickTagInput => _composer.tagInput;
  List<CaptureDraftFile> get quickFiles => _composer.files;
  String? get quickError => _composer.error;
  FocusNode get quickFocus => _composer.focus;
  bool get quickSaving => _composer.saving;
  bool get quickReading => _composer.reading;
  bool get hasQuickDraft => _composer.hasDraft;

  static final _noScopeProvider = Object();
  Object? _currentScope() {
    final scope = widget.authenticatedScope;
    return scope == null ? _noScopeProvider : scope();
  }

  late final CaptureInboxController _inbox;

  (Object?, List<CaptureTagSummary>)? _tagCatalog;
  (Object?, Map<String, int>)? _captureCounts;
  int _tagRequest = 0, _statsRequest = 0;
  bool _changingSidebar = false;
  Timer? _sidebarRefresh;
  final Object _sidebarSlotOwner = Object();
  WorkspaceSidebarSlotController? _sidebarSlot;
  bool _sidebarInitialized = false;
  int _sidebarRevision = 0;

  bool get _hasSidebarSlot =>
      _sidebarSlot != null || widget.sidebarHeader != null;

  bool get _sidebarFiltersEnabled =>
      !_changingSidebar &&
      !busy &&
      !entrySaving &&
      !quickSaving &&
      !quickReading;

  static const _layoutKey = 'captures.masonry';
  late final _layoutPreferences =
      widget.layoutPreferences ?? SharedPreferencesAsync();
  bool _masonry = true, _layoutChanged = false;

  String? error;
  bool _actionBusy = false;
  String? _promotingId;
  bool get busy => _detailEditor.busy;
  bool get entrySaving => _detailEditor.entrySaving;
  CaptureCard? get detail => _detailEditor.card;
  TextEditingController get entry => _detailEditor.entry;
  TextEditingController get tag => _detailEditor.tag;
  bool _confirmingDiscard = false;

  late final CaptureDetailEditor _detailEditor;

  CaptureToastNotice? _activeToast;
  Timer? _toastTimer;
  int _toastSeq = 0;

  void _setState(VoidCallback fn) => setState(fn);

  Future<bool> canLeave() async {
    if (quickSaving ||
        quickReading ||
        entrySaving ||
        !(ModalRoute.of(context)?.isCurrent ?? true)) {
      return false;
    }
    if (!await _detailEditor.saveTitleBeforeDeparture() || !mounted) {
      return false;
    }
    if (!hasQuickDraft && !_detailEditor.hasInput) {
      return true;
    }
    return _confirmDiscard();
  }

  Future<bool> _confirmDiscard() async {
    if (_confirmingDiscard) return false;
    _confirmingDiscard = true;
    try {
      return await showCaptureDiscardDialog(context);
    } finally {
      _confirmingDiscard = false;
    }
  }

  Future<void> _closeDetail() async {
    if (!await _detailEditor.allowDeparture() || !mounted) return;
    _clearDetail();
  }

  /// Handles Android/mobile system back: closes open detail or clears active
  /// multi-selection before allowing the workspace shell to navigate away.
  Future<bool> handleBack() async {
    if (_selectedId != null) {
      await _closeDetail();
      return true;
    }
    if (_inbox.selectedIds.isNotEmpty) {
      _inbox.clearSelection();
      return true;
    }
    return false;
  }

  void _clearDetail() {
    _detailEditor.clear();
    _inbox.startPolling();
  }

  String? get _selectedId => _detailEditor.selectedId;

  String? _neighbour(int offset) => _inbox.neighbour(_selectedId, offset);

  @override
  void initState() {
    super.initState();
    _assetCacheScope = (widget.api, _currentScope());
    assets = widget.assetService ?? AssetService(widget.api);
    repo = CaptureRepository(
      request: (method, path, {data, query}) {
        switch (method) {
          case 'GET':
            return widget.api.get(path, query: query);
          case 'POST':
            return widget.api.post(path, data: data, query: query);
          case 'PATCH':
            return widget.api.patch(path, data: data, query: query);
          case 'DELETE':
            return widget.api.delete(path, data: data, query: query);
          default:
            throw ArgumentError('Unsupported method');
        }
      },
    );
    _detailEditor = CaptureDetailEditor(
      repository: repo,
      currentScope: _currentScope,
      currentApi: () => widget.api,
      isInboxBusy: () => _actionBusy || _promotingId != null,
      confirmDiscard: _confirmDiscard,
      reportError: (message) => setState(() => error = message),
      refreshInbox: load,
      onOpened: (card) {
        _inbox.replaceCard(card);
        if (card['trashedAt'] == null) unawaited(_loadCaptureTags());
      },
      onUpdated: (card) => _inbox.replaceCard(card),
      onSettled: () => _inbox.startPolling(),
    )..addListener(_rebuild);
    _detailEditor.tagFocus.addListener(_onTagFocus);
    _inbox = CaptureInboxController(
      repository: repo,
      currentApi: () => widget.api,
      currentScope: _currentScope,
      detailActivity: () => (
        openedId: detail?['id'] as String?,
        openingId: _detailEditor.openingId,
        busy: busy,
      ),
      reportError: (message) => setState(() => error = message),
      onCardChanged: _refreshSidebarAfterCardChange,
    )..addListener(_rebuild);
    _composer = CaptureComposerController(
      repository: repo,
      assets: assets,
      currentScope: _currentScope,
      refreshInbox: () {
        _refreshSidebar();
        return load();
      },
      openCapture: select,
    )..addListener(_rebuild);
    unawaited(_restoreLayout());
    load();
    if (widget.initialCaptureId case final id?) select(id);
  }

  @override
  void didUpdateWidget(covariant CapturesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncAssetScope();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final slot = WorkspaceSidebarSlotScope.maybeOf(context);
    if (!identical(_sidebarSlot, slot)) {
      _sidebarSlot?.unbind('/captures', _sidebarSlotOwner);
      _sidebarSlot = slot;
    }
    if (_hasSidebarSlot && !_sidebarInitialized) {
      _sidebarInitialized = true;
      _refreshSidebar();
    }
  }

  void _rebuild() {
    _sidebarRevision++;
    setState(() {});
    _syncSidebarSlot();
  }

  @override
  void dispose() {
    _sidebarSlot?.unbind('/captures', _sidebarSlotOwner);
    _detailEditor.tagFocus.removeListener(_onTagFocus);
    _detailEditor.dispose();
    _sidebarRefresh?.cancel();
    _toastTimer?.cancel();
    _composer.dispose();
    _inbox.dispose();
    super.dispose();
  }

  Future<void> _restoreLayout() async {
    try {
      final saved = await _layoutPreferences.getBool(_layoutKey);
      if (mounted && !_layoutChanged && saved != null && saved != _masonry) {
        setState(() => _masonry = saved);
      }
    } catch (_) {
      // Layout is still available without local preferences.
    }
  }

  Future<void> _changeLayout(bool masonry) async {
    if (_masonry == masonry) return;
    _layoutChanged = true;
    setState(() => _masonry = masonry);
    try {
      await _layoutPreferences.setBool(_layoutKey, masonry);
    } catch (_) {
      // The current window already uses the selected layout.
    }
  }

  Future<void> load({bool more = false}) => _inbox.load(more: more);

  Future<void> select(String id) => _detailEditor.open(id);

  Future<void> action(
    Future<Map<String, dynamic>> Function(String) run, {
    String? captureId,
    void Function(String, Map<String, dynamic>)? onSuccess,
  }) => _performAction(run, captureId: captureId, onSuccess: onSuccess);

  Future<void> addQuickFiles(List<XFile> files) => _composer.addFiles(files);

  Future<void> openQuickCapture() async {
    if (widget.onOpenQuickCapture case final onOpen?) {
      onOpen();
      return;
    }
    await createDialog();
  }

  void _triggerQuickCapture() {
    if (widget.onOpenQuickCapture case final onOpen?) {
      onOpen();
      return;
    }
    unawaited(createDialog());
  }

  Future<void> _openMobileFilterSheet() => showCaptureMobileFilterSheet(
    context: context,
    inbox: _inbox,
    initialTags: _scopedTags,
    loadTags: () async {
      await _loadCaptureTags();
      return _scopedTags;
    },
  );

  int? get _resolvedMobileCount {
    final stats = _captureCounts;
    final scope = widget.authenticatedScope?.call();
    if (stats != null && stats.$1 == scope) {
      final key = switch (_inbox.view) {
        'pinned' => 'pinned',
        'archived' => 'archived',
        'trashed' => 'trashed',
        _ => 'total',
      };
      if (stats.$2[key] case final count?) return count;
    }
    if (_inbox.items.isNotEmpty || !_inbox.loading) {
      return _inbox.items.length;
    }
    return null;
  }

  Future<void> createDialog({bool fromQuick = false}) => _composer.openForm(
    context,
    fromQuick: fromQuick,
    availableTags: _scopedTags,
  );

  Future<void> promote() => _performPromote();

  Future<void> editEntry(Map e) => _performEditEntry(e);

  void _syncAssetScope() {
    final scope = (widget.api, _currentScope());
    if (_assetCacheScope == scope) return;
    _assetCacheScope = scope;
    assetReads.clear();
    _assetBytes.clear();
  }

  Uint8List? _peekAsset(String id) {
    _syncAssetScope();
    final bytes = _assetBytes.remove(id);
    if (bytes != null) _assetBytes[id] = bytes;
    return bytes;
  }

  Future<Uint8List> _readAsset(String id) {
    _syncAssetScope();
    final scope = _assetCacheScope;
    return assetReads.putIfAbsent(id, () async {
      final bytes = await assets.read(id);
      if (mounted && _assetCacheScope == scope) {
        _assetBytes.remove(id);
        _assetBytes[id] = bytes;
        while (_assetBytes.length > _maxCachedAssetBytes) {
          final evicted = _assetBytes.keys.first;
          _assetBytes.remove(evicted);
          assetReads.remove(evicted);
        }
      }
      return bytes;
    });
  }

  @override
  Widget build(BuildContext context) {
    final viewportMode = captureViewportModeOf(
      context,
      isMobileOverride: widget.isMobile,
    );
    final isDesktop = viewportMode == CaptureViewportMode.desktop;
    final usesShellSidebar = _sidebarSlot != null;
    if (usesShellSidebar) {
      if (isDesktop) {
        _syncSidebarSlot();
      } else {
        _sidebarSlot?.unbind('/captures', _sidebarSlotOwner);
      }
    }
    final hasSidebarSlot = _hasSidebarSlot;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final sidebarVisible =
        isDesktop && !widget.hideSidebar && !sidebarCollapsed && hasSidebarSlot;
    final selected = _inbox.selectedIds;
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 120;
    final showMobileQuickCaptureFab =
        viewportMode.isMobileSinglePane &&
        !keyboardOpen &&
        _selectedId == null &&
        selected.isEmpty &&
        _activeToast == null;

    final workbenchStack = CaptureWorkbenchOverlays(
      selectedCount: selected.length,
      trashedView: _inbox.view == 'trashed',
      busy: busy,
      showMobileFab: showMobileQuickCaptureFab,
      activeToast: _activeToast,
      onOrganizeWithAgent: _organizeSelectedWithAgent,
      onArchiveSelected: () => _runBatchAction(CaptureCardAction.archive),
      onTrashSelected: () => _runBatchAction(CaptureCardAction.trash),
      onRestoreSelected: () => _runBatchAction(CaptureCardAction.restore),
      onClearSelection: _inbox.clearSelection,
      onCreate: _triggerQuickCapture,
      onDismissToast: _dismissToast,
      child: _workbench(
        sidebarVisible,
        viewportMode: viewportMode,
        reserveFabSpace: showMobileQuickCaptureFab,
      ),
    );

    final body = isDesktop && !usesShellSidebar && widget.sidebarHeader != null
        ? WorkspaceSidebarFrame(
            hidden: widget.hideSidebar,
            contentKey: const ValueKey('capture-workbench'),
            sidebar: Column(
              children: [
                widget.sidebarHeader!,
                Expanded(child: _buildCaptureSidebar(context)),
                ?widget.sidebarFooter,
              ],
            ),
            content: workbenchStack,
          )
        : KeyedSubtree(
            key: const ValueKey('capture-workbench'),
            child: workbenchStack,
          );

    return Focus(
      autofocus: true,
      onKeyEvent: _captureKeys,
      child: Material(color: Colors.transparent, child: body),
    );
  }
}
