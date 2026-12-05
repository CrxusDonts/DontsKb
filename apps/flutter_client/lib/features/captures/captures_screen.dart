import 'dart:async';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_navigation.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/platform/pasteboard.dart';
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_batch_bar.dart';
import 'capture_card_tile.dart';
import 'capture_composer_controller.dart';
import 'capture_detail_editor.dart';
import 'capture_detail_layout.dart';
import 'capture_detail_pane.dart';
import 'capture_detail_requests.dart';
import 'capture_inbox_controller.dart';
import 'capture_inbox_views.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_quick_bar.dart';
import 'capture_repository.dart';
import 'capture_sidebar.dart';
import 'capture_tags.dart';
import 'capture_widgets.dart';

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
  final Object _mobileNavOwner = Object();
  WorkspaceMobileNavSlotController? _mobileNavSlot;
  (bool, bool)? _lastMobileNavSignature;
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
      final kb = context.kb;
      final discard = await showKbDialog<bool>(
        context: context,
        builder: (dialogContext) => ensureKbShadTheme(
          dialogContext,
          child: AlertDialog(
            backgroundColor: kb.readingSurfaceSolid,
            surfaceTintColor: Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: kb.borderRadiusHeroPanel,
              side: BorderSide(color: kb.rimFlat, width: 0.5),
            ),
            title: Text(
              '收集内容尚未保存',
              style: kb.uiTextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w700,
                color: kb.ink,
              ),
            ),
            content: Text(
              '离开会放弃当前窗口中的内容。',
              style: kb.uiTextStyle(fontSize: 13.5, color: kb.ink2),
            ),
            actions: [
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext, false),
                child: const Text('继续编辑'),
              ),
              ShadButton.destructive(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext, true),
                child: const Text('放弃并离开'),
              ),
            ],
          ),
        ),
      );
      return discard == true;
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

  void _showToast({
    required String message,
    String? actionLabel,
    VoidCallback? onAction,
    String? captureId,
    Duration duration = const Duration(seconds: 3),
  }) {
    _toastTimer?.cancel();
    final seq = ++_toastSeq;
    setState(() {
      _activeToast = CaptureToastNotice(
        id: seq,
        message: message,
        actionLabel: actionLabel,
        onAction: onAction == null
            ? null
            : () {
                _dismissToast(seq);
                onAction();
              },
        captureId: captureId,
      );
    });
    _toastTimer = Timer(duration, () => _dismissToast(seq));
  }

  void _dismissToast([int? id]) {
    if (id != null && _activeToast?.id != id) return;
    _toastTimer?.cancel();
    if (mounted && _activeToast != null) {
      setState(() => _activeToast = null);
    }
  }

  Future<void> _copyMarkdown(Map<String, dynamic> item) async {
    try {
      await Clipboard.setData(ClipboardData(text: captureExportMarkdown(item)));
      if (!mounted) return;
      _showToast(message: '已复制 Markdown', duration: const Duration(seconds: 2));
    } catch (_) {
      if (mounted) setState(() => error = '无法写入剪贴板，请重试。');
    }
  }

  Future<void> _copyCodeBlock(String code) async {
    try {
      await Clipboard.setData(ClipboardData(text: code));
      if (!mounted) return;
      _showToast(message: '已复制代码', duration: const Duration(seconds: 2));
    } catch (_) {
      if (mounted) setState(() => error = '无法写入剪贴板，请重试。');
    }
  }

  Future<void> _deleteCapture(Map<String, dynamic> item) async {
    if (busy || item['trashedAt'] == null) return;
    final api = widget.api;
    final scope = widget.authenticatedScope?.call();
    bool sameScope() =>
        mounted &&
        widget.api == api &&
        (widget.authenticatedScope == null ||
            (scope != null && widget.authenticatedScope?.call() == scope));
    if (!sameScope()) return;
    final id = item['id'] as String;
    setState(() => _actionBusy = true);
    var deleting = false;
    String? failure;
    try {
      final deleted = await _showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (dialog) => StatefulBuilder(
          builder: (context, update) {
            final kb = context.kb;
            return PopScope(
              canPop: !deleting,
              child: AlertDialog(
                backgroundColor: kb.readingSurfaceSolid,
                surfaceTintColor: Colors.transparent,
                shape: RoundedRectangleBorder(
                  borderRadius: kb.borderRadiusHeroPanel,
                  side: BorderSide(color: kb.rimFlat, width: 0.5),
                ),
                title: Text(
                  '永久删除这张卡片？',
                  style: kb.uiTextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: kb.ink,
                  ),
                ),
                content: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${item['displayTitle'] ?? '无标题卡片'}',
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '永久删除后无法恢复，相关追记与快照内容也会一并清除。',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.55,
                        color: kb.fgMuted,
                      ),
                    ),
                    if (failure case final message?) ...[
                      const SizedBox(height: 10),
                      KbBanner(
                        message: message,
                        tone: KbStatusTone.danger,
                        rounded: true,
                        bordered: true,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                      ),
                    ],
                  ],
                ),
                actions: [
                  TextButton(
                    autofocus: true,
                    onPressed: deleting
                        ? null
                        : () => Navigator.pop(dialog, false),
                    child: const Text('取消'),
                  ),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: kb.dangerSolid,
                      foregroundColor: kb.onDanger,
                    ),
                    onPressed: deleting
                        ? null
                        : () async {
                            if (!sameScope()) {
                              update(() => failure = '请重新登录原账号后重试。');
                              return;
                            }
                            update(() {
                              deleting = true;
                              failure = null;
                            });
                            try {
                              await repo.deletePermanently(id);
                            } on ApiException catch (error) {
                              if (error.statusCode != 404) {
                                failure =
                                    error.statusCode == null ||
                                        error.statusCode! >= 500
                                    ? '删除结果未确认，可以重试。'
                                    : '永久删除失败，请刷新后核对卡片状态。';
                              }
                            } catch (_) {
                              failure = '删除结果未确认，可以重试。';
                            }
                            if (!dialog.mounted) return;
                            if (failure == null) {
                              Navigator.pop(dialog, true);
                            } else {
                              update(() => deleting = false);
                            }
                          },
                    child: KbBusyLabel(
                      busy: deleting,
                      label: '确认永久删除',
                      busyLabel: '正在删除',
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      );
      if (!mounted || deleted != true || !sameScope()) return;
      if (_activeToast?.captureId == id) {
        _dismissToast();
      }
      setState(() {
        _inbox.removeCard(id);
        if (_selectedId == id) {
          _detailEditor.clear();
          _detailEditor.clearInputDraft();
        }
      });
      _refreshSidebar();
      await load();
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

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
      isInboxBusy: () => _actionBusy,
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
    final mobileSlot = WorkspaceMobileNavScope.maybeOf(context)?.controller;
    if (!identical(_mobileNavSlot, mobileSlot)) {
      _mobileNavSlot?.unbind('/captures', _mobileNavOwner);
      _mobileNavSlot = mobileSlot;
      _lastMobileNavSignature = null;
    }
    if (_hasSidebarSlot && !_sidebarInitialized) {
      _sidebarInitialized = true;
      _refreshSidebar();
    }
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

  void _rebuild() {
    _sidebarRevision++;
    setState(() {});
    _syncSidebarSlot();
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
        setState(() => _captureCounts = (scope, stats));
        _syncSidebarSlot();
        widget.onCaptureCountChanged?.call(stats['total'] ?? 0);
      }
    } catch (_) {
      // Filters are available even if the count request fails.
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
    setState(() => _changingSidebar = true);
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
        setState(() => _changingSidebar = false);
        _syncSidebarSlot();
      }
    }
  }

  @override
  void dispose() {
    _sidebarSlot?.unbind('/captures', _sidebarSlotOwner);
    _mobileNavSlot?.unbind('/captures', _mobileNavOwner);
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

  Future<void> action(
    Future<Map<String, dynamic>> Function(String) run, {
    String? captureId,
    void Function(String, Map<String, dynamic>)? onSuccess,
  }) async {
    final id = captureId ?? detail?['id'] as String?;
    if (id == null || busy) return;
    setState(() {
      _actionBusy = true;
      error = null;
    });
    try {
      final result = await run(id);
      if (!mounted) return;
      if (detail?['id'] == id) _detailEditor.apply(result);
      onSuccess?.call(id, result);
      _refreshSidebar();
      await load();
    } catch (e) {
      if (mounted) setState(() => error = '操作失败，请重试：$e');
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _runCardAction(
    Map<String, dynamic> card,
    CaptureCardAction selection,
  ) async {
    final id = card['id'] as String;
    final archived = card['archived'] == true;
    switch (selection) {
      case CaptureCardAction.pin:
        await action(
          (id) => repo.mutate('PATCH', id, '', {
            'pinned': card['pinned'] != true,
            'baseRevision': card['revision'],
          }),
          captureId: id,
        );
      case CaptureCardAction.archive:
        await action(
          (id) => repo.mutate('PATCH', id, '', {
            'archived': !archived,
            'baseRevision': card['revision'],
          }),
          captureId: id,
          onSuccess: (id, result) =>
              _undoNotice(id, result, trash: false, archivedBefore: archived),
        );
      case CaptureCardAction.trash:
        if (detail?['id'] == id &&
            !await _detailEditor.allowDeparture(clearInput: false)) {
          return;
        }
        if (!mounted) return;
        await action(
          (id) => repo.mutate('POST', id, '/trash'),
          captureId: id,
          onSuccess: (id, result) {
            if (_selectedId == id) {
              _detailEditor.clearInputDraft();
              _clearDetail();
            }
            _undoNotice(id, result, trash: true);
          },
        );
      case CaptureCardAction.restore:
        await action(
          (id) => repo.mutate('POST', id, '/restore'),
          captureId: id,
        );
      case CaptureCardAction.delete:
        await _deleteCapture(card);
    }
  }

  Future<void> _runBatchAction(CaptureCardAction selection) async {
    final selected = _inbox.selectedIds;
    if (busy || selected.isEmpty) return;
    final targets = [
      for (final row in _inbox.items.whereType<Map>())
        if (selected.contains(row['id'])) Map<String, dynamic>.from(row),
    ];
    if (targets.isEmpty) return;
    setState(() {
      _actionBusy = true;
      error = null;
    });
    var succeeded = 0;
    try {
      for (final card in targets) {
        final id = card['id'] as String;
        switch (selection) {
          case CaptureCardAction.archive:
            await repo.mutate('PATCH', id, '', {
              'archived': true,
              'baseRevision': card['revision'],
            });
          case CaptureCardAction.trash:
            await repo.mutate('POST', id, '/trash');
            if (_selectedId == id) {
              _detailEditor.clearInputDraft();
              _clearDetail();
            }
          case CaptureCardAction.restore:
            await repo.mutate('POST', id, '/restore');
          case CaptureCardAction.pin:
          case CaptureCardAction.delete:
            break;
        }
        succeeded++;
      }
      if (!mounted) return;
      _inbox.clearSelection();
      _refreshSidebar();
      await load();
      if (!mounted) return;
      final label = switch (selection) {
        CaptureCardAction.archive => '已归档 $succeeded 张卡片',
        CaptureCardAction.trash => '已移入回收站 $succeeded 张卡片',
        CaptureCardAction.restore => '已恢复 $succeeded 张卡片',
        _ => '已完成批量操作',
      };
      _showToast(message: label);
    } catch (e) {
      if (mounted) setState(() => error = '批量操作部分失败，请刷新确认：$e');
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  void _organizeSelectedWithAgent() {
    final selected = _inbox.selectedIds.toList(growable: false);
    if (selected.isEmpty || selected.length > 5) return;
    _inbox.clearSelection();
    widget.onOpenAgent(selected);
  }

  Future<void> _removeCaptureTag(String id, String name) => action(
    (id) => repo.mutate('DELETE', id, '/tags/${Uri.encodeComponent(name)}'),
    captureId: id,
    onSuccess: (_, _) {
      if (!_hasSidebarSlot) unawaited(_loadCaptureTags());
    },
  );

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
        setState(() => _tagCatalog = (scope, tags));
        _syncSidebarSlot();
      }
    } catch (_) {
      // Entering a tag remains available when suggestions cannot be loaded.
    }
  }

  Future<void> _addDetailTag(String raw) async {
    final card = detail;
    final name = normalizeCaptureTag(raw);
    if (card == null ||
        card['trashedAt'] != null ||
        name == null ||
        busy ||
        CaptureDetailEditor.isComposing(tag)) {
      return;
    }
    if (_captureTagNames(card).contains(name.toLowerCase())) {
      tag.clear();
      return;
    }
    final input = tag.text;
    await action(
      (id) => repo.mutate('POST', id, '/tags', {'name': name}),
      onSuccess: (id, _) {
        if (detail?['id'] == id && tag.text == input) tag.clear();
        if (!_hasSidebarSlot) unawaited(_loadCaptureTags());
      },
    );
  }

  Set<String> _captureTagNames(Map<String, dynamic> card) => {
    for (final item in (card['tags'] as List? ?? []))
      ((item as Map)['name'] as String).toLowerCase(),
  };

  void _undoNotice(
    String id,
    Map<String, dynamic> confirmed, {
    required bool trash,
    bool archivedBefore = false,
  }) {
    _showToast(
      captureId: id,
      duration: const Duration(seconds: 8),
      message: trash
          ? '已移入回收站'
          : archivedBefore
          ? '已取消归档'
          : '已归档',
      actionLabel: '撤销',
      onAction: () async {
        if (!mounted || busy) return;
        setState(() {
          _actionBusy = true;
          error = null;
        });
        try {
          final result = trash
              ? await repo.mutate('POST', id, '/restore')
              : await repo.mutate('PATCH', id, '', {
                  'archived': archivedBefore,
                  'baseRevision': confirmed['revision'],
                });
          if (!mounted) return;
          if (detail?['id'] == id) _detailEditor.apply(result);
          _refreshSidebar();
          await load();
        } catch (e) {
          if (mounted) setState(() => error = '撤销失败，请刷新后重试：$e');
        } finally {
          if (mounted) setState(() => _actionBusy = false);
        }
      },
    );
  }

  Future<void> addQuickFiles(List<XFile> files) => _composer.addFiles(files);

  Future<T?> _showDialog<T>({
    required BuildContext context,
    required WidgetBuilder builder,
    bool barrierDismissible = true,
  }) async {
    final route = DialogRoute<T>(
      context: context,
      builder: builder,
      barrierDismissible: barrierDismissible,
      barrierColor: context.kb.scrim,
    );
    final value = await Navigator.of(context).push(route);
    await route.completed;
    return value;
  }

  Future<void> openQuickCapture() => createDialog();

  Future<void> createDialog({bool fromQuick = false}) => _composer.openForm(
    context,
    fromQuick: fromQuick,
    availableTags: _scopedTags,
  );

  Future<void> promote() async {
    final id = detail?['id'] as String?;
    if (id == null || busy) return;
    setState(() {
      _actionBusy = true;
      error = null;
    });
    try {
      final result = await repo.promote(id);
      if (!mounted) return;
      await load();
      await select(id);
      final doc = result['documentId'];
      if (doc is String) widget.onOpenDocument(doc);
    } catch (e) {
      if (mounted) setState(() => error = '转正结果未确认，请重试：$e');
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _openCaptureLink(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Keep the capture available when the system link handler fails.
    }
    if (!mounted) return;
    _showToast(message: '无法打开原链接。');
  }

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

  Future<void> editEntry(Map e) async {
    final id = detail?['id'] as String?;
    if (id == null) return;
    final controller = TextEditingController(text: '${e['body'] ?? ''}');
    var saving = false;
    String? problem;
    await _showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, update) {
          final kb = context.kb;
          return AlertDialog(
            backgroundColor: kb.readingSurfaceSolid,
            surfaceTintColor: Colors.transparent,
            shape: RoundedRectangleBorder(
              borderRadius: kb.borderRadiusHeroPanel,
              side: BorderSide(color: kb.rimFlat, width: 0.5),
            ),
            title: Text(
              '编辑追记',
              style: kb.uiTextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w700,
                color: kb.ink,
              ),
            ),
            content: SizedBox(
              width: 440,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: controller,
                    maxLines: 5,
                    minLines: 3,
                    readOnly: saving,
                  ),
                  if (problem != null) ...[
                    const SizedBox(height: 10),
                    KbBanner(
                      message: problem!,
                      tone: KbStatusTone.danger,
                      rounded: true,
                      bordered: true,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: saving ? null : () => Navigator.pop(dialogContext),
                child: const Text('取消'),
              ),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        final value = controller.text.trim();
                        if (value.isEmpty) {
                          update(() => problem = '追记不能为空。');
                          return;
                        }
                        update(() {
                          saving = true;
                          problem = null;
                        });
                        try {
                          final result = await repo.mutate(
                            'PATCH',
                            id,
                            '/entries/${Uri.encodeComponent('${e['id']}')}',
                            {'body': value},
                          );
                          if (!dialogContext.mounted) return;
                          if (mounted && detail?['id'] == id) {
                            _detailEditor.apply(result);
                          }
                          await load();
                          if (dialogContext.mounted) {
                            Navigator.pop(dialogContext);
                          }
                        } catch (e) {
                          if (dialogContext.mounted) {
                            update(() => problem = '保存失败，请重试：$e');
                          }
                        } finally {
                          if (dialogContext.mounted) {
                            update(() => saving = false);
                          }
                        }
                      },
                child: KbBusyLabel(busy: saving, label: '保存', busyLabel: '保存中'),
              ),
            ],
          );
        },
      ),
    );
    controller.dispose();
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

  @override
  Widget build(BuildContext context) {
    final usesShellSidebar = _sidebarSlot != null;
    if (usesShellSidebar) {
      _syncSidebarSlot();
    }
    final hasSidebarSlot = _hasSidebarSlot;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final sidebarVisible =
        !widget.hideSidebar && !sidebarCollapsed && hasSidebarSlot;
    final selected = _inbox.selectedIds;
    final compact = isCompactViewport(context);
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 120;
    final showMobileQuickCaptureFab =
        compact &&
        !keyboardOpen &&
        _selectedId == null &&
        selected.isEmpty &&
        _activeToast == null;
    final hasMobileNavScope = _mobileNavSlot != null;
    final navClearance =
        WorkspaceMobileNavScope.maybeOf(context)?.bottomClearance ?? 0;
    _syncMobileNavSlot(
      showTrailingFab: showMobileQuickCaptureFab,
      hideBottomNav: _selectedId != null,
    );

    final workbenchStack = Stack(
      children: [
        _workbench(
          sidebarVisible,
          reserveFabSpace: !hasMobileNavScope && showMobileQuickCaptureFab,
        ),
        Positioned(
          left: 16,
          right: 16,
          bottom: (_activeToast != null ? 68 : 16) + navClearance,
          child: Center(
            child: AnimatedSwitcher(
              duration: KbMotion.overlayOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: selected.isEmpty
                  ? const SizedBox.shrink()
                  : CaptureBatchBar(
                      selectedCount: selected.length,
                      trashedView: _inbox.view == 'trashed',
                      busy: busy,
                      onOrganizeWithAgent: _organizeSelectedWithAgent,
                      onArchiveSelected: () =>
                          _runBatchAction(CaptureCardAction.archive),
                      onTrashSelected: () =>
                          _runBatchAction(CaptureCardAction.trash),
                      onRestoreSelected: () =>
                          _runBatchAction(CaptureCardAction.restore),
                      onClear: _inbox.clearSelection,
                    ),
            ),
          ),
        ),
        if (!hasMobileNavScope && showMobileQuickCaptureFab)
          Positioned(
            right: 16,
            bottom: 16,
            child: KbGlassCircleButton(
              key: const ValueKey('mobile-quick-capture-fab'),
              icon: LucideIcons.plus,
              tooltip: '随手记',
              glow: true,
              size: 62,
              iconSize: 26,
              onPressed: createDialog,
            ),
          ),
        Positioned(
          left: 16,
          right: 16,
          bottom: 16 + navClearance,
          child: IgnorePointer(
            ignoring: _activeToast == null,
            child: Center(
              child: AnimatedSwitcher(
                duration: KbMotion.viewOf(context),
                reverseDuration: KbMotion.overlayOf(context),
                switchInCurve: KbMotion.easeOut,
                switchOutCurve: KbMotion.easeIn,
                transitionBuilder: (child, animation) {
                  if (KbMotion.isReduced(context)) return child;
                  return FadeTransition(
                    opacity: animation,
                    child: AnimatedBuilder(
                      animation: animation,
                      child: child,
                      builder: (context, inner) {
                        final t = animation.value;
                        return Transform.translate(
                          offset: Offset(0, 10.0 * (1 - t)),
                          child: Transform.scale(
                            scale: 0.96 + 0.04 * t,
                            child: inner,
                          ),
                        );
                      },
                    ),
                  );
                },
                child: _activeToast == null
                    ? const SizedBox.shrink(key: ValueKey('no-capture-toast'))
                    : CaptureFloatingToast(
                        key: ValueKey('capture-toast-${_activeToast!.id}'),
                        notice: _activeToast!,
                        onDismiss: () => _dismissToast(_activeToast!.id),
                      ),
              ),
            ),
          ),
        ),
      ],
    );

    final body = !usesShellSidebar && widget.sidebarHeader != null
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

  Widget _workbench(bool sidebar, {bool reserveFabSpace = false}) {
    final compactViewport = isCompactViewport(context);
    Widget mainColumn({required bool visible}) => Column(
      children: [
        _topbar(context),
        if (!compactViewport)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: _masonry ? 1080.0 : 760.0,
                ),
                child: CaptureQuickBar(
                  textController: quickText,
                  tagController: _composer.tagInput,
                  focusNode: quickFocus,
                  files: _composer.files,
                  tags: _composer.tags,
                  availableTags: _scopedTags,
                  saving: quickSaving,
                  reading: quickReading,
                  dragging: _composer.dragging,
                  dropEnabled:
                      visible && (ModalRoute.of(context)?.isCurrent ?? true),
                  error: _composer.error,
                  confirmationMessage: _composer.confirmation,
                  onDragChanged: _composer.setDragging,
                  onDropDone: _composer.drop,
                  onPaste: () => _composer.paste(
                    widget.clipboardImage ?? readClipboardImage,
                  ),
                  onSubmit: _composer.submit,
                  onPickFiles: _composer.pickFiles,
                  onRemoveFile: _composer.removeFile,
                  onAddTag: _composer.addTag,
                  onPickTag: _composer.addTag,
                  onRemoveTag: _composer.removeTag,
                  onExpandFullForm: () => createDialog(fromQuick: true),
                ),
              ),
            ),
          ),
        _filterToolbar(context, sidebar),
        if (error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: KbBanner(
              message: error!,
              onDismiss: () => setState(() => error = null),
              tone: KbStatusTone.danger,
              rounded: true,
              bordered: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
          ),
        Expanded(
          child: KbViewTransition(
            destination: compactViewport ? false : _masonry,
            duration: KbMotion.expand,
            slideOffsetY: 6.0,
            child: CaptureInboxList(
              controller: _inbox,
              masonry: compactViewport ? false : _masonry,
              compactGrouped: compactViewport,
              reserveBottomSpace:
                  _inbox.selectedIds.isNotEmpty ||
                  _activeToast != null ||
                  reserveFabSpace,
              onRefresh: compactViewport
                  ? () async {
                      _refreshSidebar();
                      await _inbox.load();
                    }
                  : null,
              buildCard: (card) =>
                  _buildCaptureCard(card, groupedRow: compactViewport),
            ),
          ),
        ),
      ],
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 720;
        final detailWidth = narrow
            ? constraints.maxWidth
            : constraints.maxWidth >= 1024
            ? (constraints.maxWidth * 0.40).clamp(420.0, 640.0)
            : (constraints.maxWidth * 0.45).clamp(360.0, 440.0);
        return CaptureDetailLayout(
          key: ValueKey((widget.api, _currentScope())),
          narrow: narrow,
          detailWidth: detailWidth,
          inbox: mainColumn(visible: !narrow || _selectedId == null),
          detail: _selectedId == null
              ? null
              : _buildDetailPane(showBackButton: narrow),
        );
      },
    );
  }

  Widget _topbar(BuildContext context) {
    final view = _inbox.view;
    final kind = _inbox.kind;
    final kb = context.kb;
    final viewTitle = captureViewTitle(view);
    final activeFilterLabels = [
      if (kind.isNotEmpty) captureKindLabel(kind),
      if (_inbox.tagFilter.text.trim().isNotEmpty)
        '#${_inbox.tagFilter.text.trim()}',
    ];
    final compactViewport = isCompactViewport(context);

    if (compactViewport) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const WorkspaceMobileDrawerButton(size: 44),
                const Spacer(),
                if (view == 'random') ...[
                  CaptureActionButton(
                    label: '换一批',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: _inbox.loading
                        ? null
                        : () => _inbox.applySearch(refresh: true),
                  ),
                  if (widget.onSearchWorkspace != null)
                    const SizedBox(width: 8),
                ],
                if (widget.onSearchWorkspace != null)
                  KbGlassCircleButton(
                    key: const ValueKey('mobile-nav-search'),
                    icon: LucideIcons.search,
                    tooltip: '搜索',
                    size: 44,
                    iconSize: 18,
                    onPressed: widget.onSearchWorkspace,
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              viewTitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 34,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.6,
                height: 1.15,
                color: kb.ink,
              ),
            ),
          ],
        ),
      );
    }

    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight + 6,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 580;
            final reserveCollapsedExpand =
                WorkspaceSidebarChromeScope.isCollapsedOf(context) ||
                (widget.hideSidebar && widget.sidebarHeader != null);
            return Row(
              children: [
                if (reserveCollapsedExpand) ...[
                  const MacTrafficLightSpacer(),
                  const SizedBox(width: 44),
                ],
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Text(
                          viewTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.35,
                            color: kb.ink,
                          ),
                        ),
                      ),
                      if (activeFilterLabels.isNotEmpty && !compact) ...[
                        const SizedBox(width: 10),
                        for (final label in activeFilterLabels) ...[
                          KbStatusPill(
                            label: label,
                            tone: KbStatusTone.primary,
                          ),
                          const SizedBox(width: 6),
                        ],
                      ],
                    ],
                  ),
                ),
                if (view == 'random') ...[
                  const SizedBox(width: 8),
                  CaptureActionButton(
                    label: '换一批',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: _inbox.loading
                        ? null
                        : () => _inbox.applySearch(refresh: true),
                  ),
                ] else if (!compact) ...[
                  const SizedBox(width: 8),
                  CaptureActionButton(
                    label: '随便看看',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: _inbox.loading
                        ? null
                        : () => _inbox.setFilters(view: 'random'),
                  ),
                ],
                const SizedBox(width: 8),
                KbSegmentedControl<bool>(
                  value: _masonry,
                  semanticLabel: '布局视图',
                  options: [
                    KbSegmentedOption(
                      value: true,
                      label: '瀑布流',
                      icon: compact ? null : LucideIcons.layoutGrid,
                    ),
                    KbSegmentedOption(
                      value: false,
                      label: '时间流',
                      icon: compact ? null : LucideIcons.list,
                    ),
                  ],
                  onChanged: _changeLayout,
                ),
                const SizedBox(width: 8),
                IconButton(
                  onPressed: () {
                    _refreshSidebar();
                    _inbox.applySearch(refresh: true);
                  },
                  style: IconButton.styleFrom(
                    backgroundColor: kb.glassChrome,
                    shape: CircleBorder(
                      side: BorderSide(color: kb.rimFlat, width: 0.5),
                    ),
                    minimumSize: const Size(32, 32),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    padding: EdgeInsets.zero,
                  ),
                  icon: _inbox.loading && _inbox.items.isNotEmpty
                      ? KbSpinner(color: kb.ink2, label: '正在读取收集卡片')
                      : Icon(LucideIcons.refreshCw, size: 15, color: kb.ink2),
                  tooltip: '刷新',
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 32,
                    minHeight: 32,
                  ),
                  padding: EdgeInsets.zero,
                ),
                const SizedBox(width: 8),
                CaptureActionButton(
                  label: '收集',
                  icon: LucideIcons.plus,
                  compact: true,
                  onPressed: createDialog,
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _filterToolbar(BuildContext context, bool sidebar) {
    final kb = context.kb;
    if (isCompactViewport(context)) {
      const mobileViews = <(String, String)>[
        ('all', '全部'),
        ('pinned', '星标'),
        ('random', '随便看看'),
        ('archived', '归档'),
      ];
      final activeTag = _inbox.tagFilter.text.trim();
      final activeKind = _inbox.kind;
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            CaptureInboxSearchField(controller: _inbox, expand: true),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (value, label) in mobileViews) ...[
                    CaptureTagChip(
                      label: label,
                      prefix: '',
                      active: _inbox.view == value,
                      onTap: () =>
                          _inbox.setFilters(view: value, clearSelection: true),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (_inbox.view == 'trashed') ...[
                    CaptureTagChip(
                      label: '回收站',
                      prefix: '',
                      active: true,
                      deleteTooltip: '退出回收站视图',
                      onDelete: () =>
                          _inbox.setFilters(view: 'all', clearSelection: true),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (activeKind.isNotEmpty) ...[
                    CaptureTagChip(
                      label: captureKindLabel(activeKind),
                      prefix: '',
                      active: true,
                      deleteTooltip: '清除类型筛选',
                      onDelete: () => _inbox.setFilters(kind: ''),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (activeTag.isNotEmpty)
                    CaptureTagChip(
                      label: activeTag,
                      active: true,
                      deleteTooltip: '清除标签筛选',
                      onDelete: () => _inbox.setFilters(tag: ''),
                    ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (!sidebar)
            KbSelect<String>(
              key: const ValueKey('capture-view-select'),
              variant: KbSelectVariant.glass,
              expanded: false,
              minWidth: 96,
              value: _inbox.view,
              semanticLabel: '收集视图筛选',
              options: const <KbSelectOption<String>>[
                KbSelectOption<String>(value: 'all', label: '全部'),
                KbSelectOption<String>(value: 'pinned', label: '置顶'),
                KbSelectOption<String>(value: 'random', label: '随便看看'),
                KbSelectOption<String>(value: 'archived', label: '归档'),
                KbSelectOption<String>(value: 'trashed', label: '回收站'),
              ],
              onChanged: (v) {
                if (v != null) {
                  _inbox.setFilters(view: v, clearSelection: true);
                }
              },
            ),
          if (!sidebar)
            KbSelect<String>(
              key: const ValueKey('capture-kind-select'),
              variant: KbSelectVariant.glass,
              expanded: false,
              minWidth: 104,
              value: _inbox.kind,
              semanticLabel: '收集类型筛选',
              options: const <KbSelectOption<String>>[
                KbSelectOption<String>(value: '', label: '所有类型'),
                KbSelectOption<String>(value: 'note', label: '文字'),
                KbSelectOption<String>(value: 'link', label: '链接'),
                KbSelectOption<String>(value: 'quote', label: '引用'),
                KbSelectOption<String>(value: 'image', label: '图片'),
              ],
              onChanged: (v) => _inbox.setFilters(kind: v ?? ''),
            ),
          CaptureInboxSearchField(controller: _inbox),
          if (!sidebar)
            SizedBox(
              width: 136,
              child: TextField(
                controller: _inbox.tagFilter,
                onSubmitted: (_) => _inbox.applySearch(refresh: true),
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink),
                decoration: InputDecoration(
                  labelText: '标签',
                  floatingLabelBehavior: FloatingLabelBehavior.never,
                  isDense: true,
                  filled: true,
                  fillColor: kb.glass,
                  border: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.rimFlat, width: 0.5),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.rimFlat, width: 0.5),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.amber, width: 1),
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                ),
              ),
            ),
          if (!sidebar)
            IconButton(
              onPressed: () => _inbox.applySearch(refresh: true),
              icon: Icon(LucideIcons.search, size: 15, color: kb.ink2),
              tooltip: '应用筛选',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
        ],
      ),
    );
  }

  Widget _buildCaptureCard(
    Map<String, dynamic> card, {
    bool groupedRow = false,
  }) {
    final id = card['id'] as String;
    final selected = _inbox.selectedIds;
    return CaptureCardTile(
      key: ValueKey('capture-card-$id'),
      item: card,
      opened: _selectedId == id,
      multiSelected: selected.contains(id),
      selectionMode: selected.isNotEmpty,
      busy: busy,
      groupedRow: groupedRow,
      loadAsset: _readAsset,
      peekAsset: _peekAsset,
      onTap: () => select(id),
      onToggleSelect: () => _inbox.toggleSelection(id),
      onAction: (action) => _runCardAction(card, action),
      onOpenLink: _openCaptureLink,
      onFilterTag: _inbox.toggleTagFilter,
      onRemoveTag: (name) => _removeCaptureTag(id, name),
    );
  }

  Widget _buildDetailPane({required bool showBackButton}) {
    final id = _selectedId!;
    final card = detail;
    final summary =
        card ??
        _inbox.items
            .whereType<CaptureCard>()
            .where((item) => item['id'] == id)
            .firstOrNull;
    final previous = _neighbour(-1);
    final next = _neighbour(1);
    final failure = _detailEditor.readError;
    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CaptureDetailHeader(
            card: summary ?? const {},
            showBackButton: showBackButton,
            onClose: _closeDetail,
            onPrevious: busy || previous == null
                ? null
                : () => select(previous),
            onNext: busy || next == null ? null : () => select(next),
            onCopyMarkdown: card == null ? null : () => _copyMarkdown(card),
          ),
          Expanded(
            child: CaptureCardTransition(
              id: id,
              index: _inbox.items.indexWhere((item) => item['id'] == id),
              child: card != null
                  ? _detailContent(card)
                  : failure != null
                  ? KbEmptyState(
                      title: '无法打开卡片',
                      description: failure,
                      action: ShadButton.outline(
                        onPressed: () => select(id),
                        child: const Text('重试'),
                      ),
                    )
                  : SingleChildScrollView(
                      child: KbDetailLoading(
                        label: '正在读取卡片…',
                        title: summary == null
                            ? null
                            : captureDisplayTitle(summary),
                      ),
                    ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _detailContent(CaptureCard card) {
    return CaptureDetailPane(
      card: card,
      busy: busy,
      entrySaving: entrySaving,
      linkReader: _detailEditor.linkReader,
      activeImageId: _detailEditor.activeImageId,
      titleController: _detailEditor.title,
      titleFocus: _detailEditor.titleFocus,
      titleDirty: _detailEditor.titleDirty,
      titleProblem: _detailEditor.titleProblem,
      titleConflict: _detailEditor.titleConflict,
      titleSaved: _detailEditor.titleSaved,
      titleSaving: _detailEditor.titleSaving,
      tagController: tag,
      tagFocus: _detailEditor.tagFocus,
      tagSuggestions: _scopedTags,
      entryController: entry,
      loadAsset: _readAsset,
      peekAsset: _peekAsset,
      onRetryAsset: (id) => setState(() {
        assetReads.remove(id);
        _assetBytes.remove(id);
      }),
      onSelectImage: _detailEditor.selectImage,
      onToggleLinkReader: _detailEditor.toggleLinkReader,
      onTitleChanged: _detailEditor.titleChanged,
      onCommitTitle: _detailEditor.commitTitle,
      onCancelTitleEdit: _detailEditor.cancelTitleEdit,
      onSaveTitle: _detailEditor.saveTitle,
      onReadLatestTitle: _detailEditor.readLatestTitle,
      onOpenLink: _openCaptureLink,
      onOpenAgent: () => widget.onOpenAgent([card['id'] as String]),
      onPromote: promote,
      onCardAction: (selection) => _runCardAction(card, selection),
      onRefreshSnapshot: () => action(
        (id) => repo.mutate('POST', id, '/refresh-snapshot'),
        onSuccess: (_, _) => _detailEditor.startPolling(),
      ),
      onReEnrich: () => action(
        (id) => repo.mutate('POST', id, '/re-enrich'),
        onSuccess: (_, _) => _detailEditor.startPolling(),
      ),
      onAddTag: (raw) => unawaited(_addDetailTag(raw)),
      onRemoveTag: (name) => _removeCaptureTag(card['id'] as String, name),
      onAddEntry: _detailEditor.addEntry,
      onEditEntry: editEntry,
      onDeleteEntry: (entryId) => action(
        (id) => repo.mutate(
          'DELETE',
          id,
          '/entries/${Uri.encodeComponent(entryId)}',
        ),
      ),
      onCopyCodeBlock: _copyCodeBlock,
    );
  }
}
