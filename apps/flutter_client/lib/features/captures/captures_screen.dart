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
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_batch_bar.dart';
import 'capture_card_tile.dart';
import 'capture_composer_controller.dart';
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
  });

  final ApiClient api;
  final AssetService? assetService;
  final Future<Uint8List?> Function()? clipboardImage;
  final void Function(String) onOpenDocument;
  final void Function(String) onOpenAgent;
  final String? initialCaptureId;
  final Object? Function()? authenticatedScope;
  final bool Function()? agentOpen;
  final SharedPreferencesAsync? layoutPreferences;
  final bool hideSidebar;
  final Widget? sidebarHeader, sidebarFooter;
  final VoidCallback? onCloseAgent;

  @override
  CapturesScreenState createState() => CapturesScreenState();
}

class CapturesScreenState extends State<CapturesScreen> {
  late final CaptureRepository repo;
  late final AssetService assets;
  final Map<String, Future<Uint8List>> assetReads = {};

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

  final entry = TextEditingController();
  final tag = TextEditingController();
  final _tagFocus = FocusNode();
  final _title = TextEditingController();
  final _titleFocus = FocusNode();

  String _confirmedTitle = '';
  String? _titleProblem;
  bool _titleConflict = false, _titleSaved = false;
  Future<bool>? _titleWrite;

  (Object?, List<CaptureTagSummary>)? _tagCatalog;
  (Object?, Map<String, int>)? _captureCounts;
  int _tagRequest = 0, _statsRequest = 0;
  bool _changingSidebar = false;
  Timer? _sidebarRefresh;

  bool get _titleDirty => _title.text.trim() != _confirmedTitle;
  bool get _hasDetailInput =>
      _titleDirty || entry.text.trim().isNotEmpty || tag.text.trim().isNotEmpty;

  Map<String, dynamic>? detail;
  static const _layoutKey = 'captures.masonry';
  late final _layoutPreferences =
      widget.layoutPreferences ?? SharedPreferencesAsync();
  bool _masonry = true, _layoutChanged = false;

  String? error;
  bool busy = false, entrySaving = false;
  bool linkReader = false;
  String? _activeImageId;
  bool _confirmingDiscard = false;

  late final CaptureDetailRequests _detailRequests;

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
    if (!await _saveTitleBeforeDeparture() || !mounted) return false;
    if (!hasQuickDraft && !_hasDetailInput) {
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
            title: Text(
              '收集内容尚未保存',
              style: kb.uiTextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            content: Text(
              '离开会放弃当前窗口中的内容。',
              style: kb.uiTextStyle(fontSize: 13.5, color: kb.fgMuted),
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

  Future<bool> _allowDetailDeparture({bool clearInput = true}) async {
    if (!await _saveTitleBeforeDeparture() || !mounted || busy) return false;
    if (!_hasDetailInput) return true;
    if (!await _confirmDiscard() || !mounted) return false;
    if (clearInput) {
      entry.clear();
      tag.clear();
    }
    return true;
  }

  Future<void> _closeDetail() async {
    if (!await _allowDetailDeparture() || !mounted) return;
    _clearDetail();
  }

  void _clearDetail() {
    setState(() {
      _detailRequests.invalidate();
      detail = null;
      _activeImageId = null;
      _resetTitle('');
    });
    _inbox.startPolling();
  }

  static bool _isComposing(TextEditingController controller) {
    final range = controller.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  static String _serverTitle(Map<String, dynamic> card) =>
      (card['title'] as String? ?? '').trim();

  void _resetTitle(String confirmed, {bool saved = false}) {
    _confirmedTitle = confirmed;
    if (_title.text != confirmed || _isComposing(_title)) {
      _title.value = TextEditingValue(
        text: confirmed,
        selection: TextSelection.collapsed(offset: confirmed.length),
      );
    }
    _titleProblem = null;
    _titleConflict = false;
    _titleSaved = saved;
  }

  void _applyDetail(Map<String, dynamic> card) {
    if (!_titleDirty &&
        !_isComposing(_title) &&
        !_titleFocus.hasFocus &&
        _confirmedTitle != _serverTitle(card)) {
      _resetTitle(_serverTitle(card));
    }
    detail = card;
  }

  void _onTitleFocus() {
    if (_titleFocus.hasFocus || _isComposing(_title)) return;
    final card = detail;
    if (card != null && !_titleDirty && _confirmedTitle != _serverTitle(card)) {
      setState(() => _resetTitle(_serverTitle(card)));
    } else if (_titleProblem == null) {
      unawaited(_saveTitle());
    }
  }

  void _commitTitle() {
    if (_isComposing(_title)) return;
    _titleFocus.unfocus();
    unawaited(_saveTitle());
  }

  void _cancelTitleEdit() {
    _titleFocus.unfocus();
    setState(() => _resetTitle(_confirmedTitle));
  }

  Future<bool> _saveTitleBeforeDeparture() async {
    if (_titleWrite case final write?) return write;
    if (_isComposing(_title)) return false;
    if (!_titleDirty || _titleProblem != null) return true;
    return _saveTitle();
  }

  Future<bool> _saveTitle() {
    if (_titleWrite case final write?) return write;
    final card = detail;
    if (!mounted || card == null || !_titleDirty) return Future.value(true);
    if (busy ||
        _titleConflict ||
        _isComposing(_title) ||
        card['trashedAt'] != null) {
      return Future.value(false);
    }
    if (_serverTitle(card) != _confirmedTitle) {
      _markTitleConflict();
      return Future.value(false);
    }
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) {
      return Future.value(false);
    }
    final value = _title.text.trim();
    return _titleWrite = _writeTitle(
      card,
      value,
      scope,
    ).whenComplete(() => _titleWrite = null);
  }

  void _markTitleConflict() => setState(() {
    _titleConflict = true;
    _titleProblem = '卡片标题已更新，请读取最新版本后重试。';
  });

  Future<bool> _writeTitle(
    Map<String, dynamic> card,
    String value,
    Object? scope,
  ) async {
    final id = card['id'] as String;
    bool current() =>
        mounted &&
        detail?['id'] == id &&
        widget.authenticatedScope?.call() == scope;
    setState(() {
      busy = true;
      _titleSaved = false;
      _titleProblem = null;
    });
    try {
      final result = await repo.mutate('PATCH', id, '', {
        if (value.isEmpty) 'clearTitle': true else 'title': value,
        'baseRevision': card['revision'],
      });
      if (!current()) return false;
      setState(() {
        detail = result;
        _resetTitle(_serverTitle(result), saved: true);
      });
      await load();
      return current();
    } catch (failure) {
      if (current()) {
        if (failure is ApiException && failure.statusCode == 409) {
          _markTitleConflict();
        } else {
          setState(() => _titleProblem = '标题保存失败，请重试。');
        }
      }
      return false;
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _readLatestTitle() async {
    final id = detail?['id'] as String?;
    final scope = widget.authenticatedScope?.call();
    if (id == null ||
        busy ||
        (widget.authenticatedScope != null && scope == null)) {
      return;
    }
    setState(() => busy = true);
    try {
      final latest = await repo.get(id);
      if (!mounted ||
          detail?['id'] != id ||
          widget.authenticatedScope?.call() != scope) {
        return;
      }
      setState(() {
        detail = latest;
        _confirmedTitle = _serverTitle(latest);
        _titleConflict = false;
        _titleProblem = _titleDirty ? '已读取最新版本，输入已保留，请确认后保存。' : null;
      });
      _startDetailPolling();
    } catch (_) {
      if (mounted) setState(() => _titleProblem = '读取最新版本失败，请重试。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  String? _neighbour(int offset) =>
      _inbox.neighbour(detail?['id'] as String?, offset);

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
      _title,
    ].any(_isComposing)) {
      return KeyEventResult.ignored;
    }
    final key = event.logicalKey;
    final current = detail;
    if (keyboard.isMetaPressed || keyboard.isControlPressed) {
      if (key == LogicalKeyboardKey.keyJ &&
          current != null &&
          current['trashedAt'] == null &&
          !busy) {
        widget.onOpenAgent(current['id'] as String);
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    if (key == LogicalKeyboardKey.enter ||
        key == LogicalKeyboardKey.numpadEnter) {
      if (_titleFocus.hasPrimaryFocus) {
        _commitTitle();
        return KeyEventResult.handled;
      }
      if (_tagFocus.hasPrimaryFocus) {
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
        current == null &&
        _inbox.selectedIds.isNotEmpty) {
      _inbox.clearSelection();
      return KeyEventResult.handled;
    }
    if (current == null || busy || widget.agentOpen?.call() == true) {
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
    setState(() => busy = true);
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
                title: Text(
                  '永久删除这张卡片？',
                  style: kb.uiTextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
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
                      CaptureInlineAlert(message: message),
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
                      backgroundColor: kb.danger,
                      foregroundColor: kb.onPrimary,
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
                    child: Text(deleting ? '正在删除…' : '确认永久删除'),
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
        if (detail?['id'] == id) {
          _detailRequests.invalidate();
          detail = null;
          _resetTitle('');
          entry.clear();
          tag.clear();
        }
      });
      _refreshSidebar();
      await load();
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void initState() {
    super.initState();
    assets = widget.assetService ?? AssetService(widget.api);
    _titleFocus.addListener(_onTitleFocus);
    _tagFocus.addListener(_onTagFocus);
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
    _detailRequests = CaptureDetailRequests(
      repository: repo,
      currentScope: _currentScope,
      currentApi: () => widget.api,
      currentDetail: () => detail,
      isBusy: () => busy,
    );
    _inbox = CaptureInboxController(
      repository: repo,
      currentApi: () => widget.api,
      currentScope: _currentScope,
      detailActivity: () => (
        openedId: detail?['id'] as String?,
        openingId: _detailRequests.openingId,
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
    _refreshSidebar();
    load();
    if (widget.initialCaptureId case final id?) select(id);
  }

  void _rebuild() => setState(() {});

  void _refreshSidebar() {
    if (widget.sidebarHeader == null) return;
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
        setState(() => _captureCounts = (scope, stats));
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
    try {
      if (detail != null && !await _allowDetailDeparture()) return;
      if (!mounted || widget.authenticatedScope?.call() != scope) return;
      if (detail != null) _clearDetail();
      widget.onCloseAgent?.call();
      _inbox.setFilters(
        view: nextView,
        kind: nextKind,
        tag: nextTag,
        clearSelection: true,
      );
    } finally {
      if (mounted) setState(() => _changingSidebar = false);
    }
  }

  @override
  void dispose() {
    _detailRequests.dispose();
    _sidebarRefresh?.cancel();
    _toastTimer?.cancel();
    _composer.dispose();
    _inbox.dispose();
    entry.dispose();
    tag.dispose();
    _tagFocus.removeListener(_onTagFocus);
    _tagFocus.dispose();
    _titleFocus.removeListener(_onTitleFocus);
    _titleFocus.dispose();
    _title.dispose();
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

  Future<void> select(String id) async {
    if (detail?['id'] == id && (_hasDetailInput || busy)) return;
    if (detail != null &&
        detail?['id'] != id &&
        !await _allowDetailDeparture()) {
      return;
    }
    if (!mounted) return;
    await _detailRequests.open(
      id,
      onOpening: () {
        if (detail?['id'] != id) _activeImageId = null;
        setState(() {
          detail = null;
          _resetTitle('');
          error = null;
        });
      },
      onOpened: (value) {
        setState(() {
          detail = value;
          _inbox.replaceCard(value);
          _resetTitle(_serverTitle(value));
          linkReader = captureHasReadableSnapshot(value);
        });
        _startDetailPolling();
        if (value['trashedAt'] == null) unawaited(_loadCaptureTags());
      },
      onError: (failure) => setState(() => error = '读取失败：$failure'),
      onSettled: _inbox.startPolling,
    );
  }

  void _refreshSidebarAfterCardChange(
    Map<String, dynamic> before,
    Map<String, dynamic> fresh,
  ) {
    if (widget.sidebarHeader == null) return;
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

  void _startDetailPolling() => _detailRequests.poll((before, fresh) {
    setState(() {
      _applyDetail(fresh);
      if (!captureHasReadableSnapshot(before) &&
          captureHasReadableSnapshot(fresh)) {
        linkReader = true;
      }
      _inbox.replaceCard(fresh);
    });
  });

  Future<void> action(
    Future<Map<String, dynamic>> Function(String) run, {
    String? captureId,
    void Function(String, Map<String, dynamic>)? onSuccess,
  }) async {
    final id = captureId ?? detail?['id'] as String?;
    if (id == null || busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await run(id);
      if (!mounted) return;
      if (detail?['id'] == id) setState(() => _applyDetail(result));
      onSuccess?.call(id, result);
      _refreshSidebar();
      await load();
    } catch (e) {
      if (mounted) setState(() => error = '操作失败，请重试：$e');
    } finally {
      if (mounted) setState(() => busy = false);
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
            !await _allowDetailDeparture(clearInput: false)) {
          return;
        }
        if (!mounted) return;
        await action(
          (id) => repo.mutate('POST', id, '/trash'),
          captureId: id,
          onSuccess: (id, result) {
            if (detail?['id'] == id) {
              entry.clear();
              tag.clear();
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
      busy = true;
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
            if (detail?['id'] == id) {
              entry.clear();
              tag.clear();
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
      if (mounted) setState(() => busy = false);
    }
  }

  void _organizeSelectedWithAgent() {
    final selected = _inbox.selectedIds;
    if (selected.isEmpty || selected.length > 5) return;
    final firstId = selected.first;
    _inbox.clearSelection();
    widget.onOpenAgent(firstId);
  }

  Future<void> _removeCaptureTag(String id, String name) => action(
    (id) => repo.mutate('DELETE', id, '/tags/${Uri.encodeComponent(name)}'),
    captureId: id,
    onSuccess: (_, _) {
      if (widget.sidebarHeader == null) unawaited(_loadCaptureTags());
    },
  );

  void _onTagFocus() {
    if (_tagFocus.hasFocus) unawaited(_loadCaptureTags());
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
        setState(() => _tagCatalog = (scope, tags));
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
        _isComposing(tag)) {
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
        if (widget.sidebarHeader == null) unawaited(_loadCaptureTags());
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
          busy = true;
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
          if (detail?['id'] == id) setState(() => _applyDetail(result));
          _refreshSidebar();
          await load();
        } catch (e) {
          if (mounted) setState(() => error = '撤销失败，请刷新后重试：$e');
        } finally {
          if (mounted) setState(() => busy = false);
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

  Future<void> createDialog({bool fromQuick = false}) =>
      _composer.openForm(context, fromQuick: fromQuick);

  Future<void> promote() async {
    final id = detail?['id'] as String?;
    if (id == null || busy) return;
    setState(() {
      busy = true;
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
      if (mounted) setState(() => busy = false);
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

  Future<void> _addEntry() async {
    final id = detail?['id'] as String?;
    final value = entry.text.trim();
    if (id == null || value.isEmpty || busy) return;
    setState(() {
      busy = true;
      entrySaving = true;
      error = null;
    });
    try {
      final result = await repo.mutate('POST', id, '/entries', {'body': value});
      if (!mounted) return;
      if (detail?['id'] == id) {
        setState(() => _applyDetail(result));
        if (entry.text.trim() == value) entry.clear();
      }
      await load();
    } catch (e) {
      if (mounted) setState(() => error = '追记结果未确认，请刷新核对后重试：$e');
    } finally {
      if (mounted) {
        setState(() {
          busy = false;
          entrySaving = false;
        });
      }
    }
  }

  Future<Uint8List> _readAsset(String id) =>
      assetReads.putIfAbsent(id, () => assets.read(id));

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
            title: Text(
              '编辑追记',
              style: kb.uiTextStyle(fontSize: 16, fontWeight: FontWeight.w600),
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
                    CaptureInlineAlert(message: problem!),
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
                            setState(() => _applyDetail(result));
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
                child: Text(saving ? '保存中…' : '保存'),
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasSidebarSlot = widget.sidebarHeader != null;
    final sidebarVisible = !widget.hideSidebar && hasSidebarSlot;
    final scope = widget.authenticatedScope?.call();
    final stats = _captureCounts;
    final selected = _inbox.selectedIds;
    final enabled =
        !_changingSidebar &&
        !busy &&
        !entrySaving &&
        !quickSaving &&
        !quickReading;

    final workbenchStack = Stack(
      children: [
        _workbench(sidebarVisible),
        Positioned(
          left: 16,
          right: 16,
          bottom: _activeToast != null ? 68 : 16,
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
        if (_activeToast case final toast?)
          Positioned(
            left: 16,
            right: 16,
            bottom: 16,
            child: Center(
              child: CaptureFloatingToast(
                notice: toast,
                onDismiss: () => _dismissToast(toast.id),
              ),
            ),
          ),
      ],
    );

    final body = hasSidebarSlot
        ? WorkspaceSidebarFrame(
            hidden: widget.hideSidebar,
            contentKey: const ValueKey('capture-workbench'),
            sidebar: Column(
              children: [
                widget.sidebarHeader!,
                Expanded(
                  child: CaptureSidebar(
                    view: _inbox.view,
                    kind: _inbox.kind,
                    tag: _inbox.tagFilter.text,
                    counts: stats != null && stats.$1 == scope
                        ? stats.$2
                        : const {},
                    tags: _scopedTags,
                    onView: enabled
                        ? (value) => _changeSidebarFilter(
                            nextView: value,
                            nextKind: '',
                            nextTag: '',
                          )
                        : null,
                    onKind: enabled
                        ? (value) => _changeSidebarFilter(nextKind: value)
                        : null,
                    onTag: enabled
                        ? (value) => _changeSidebarFilter(nextTag: value)
                        : null,
                  ),
                ),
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
      child: ColoredBox(color: kb.paper, child: body),
    );
  }

  Widget _workbench(bool sidebar) {
    final kb = context.kb;
    Widget mainColumn() => Column(
      children: [
        _topbar(context),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Center(
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: _masonry ? 1080.0 : 760.0),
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
                dropEnabled: ModalRoute.of(context)?.isCurrent ?? true,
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
            child: CaptureInlineAlert(
              message: error!,
              onDismiss: () => setState(() => error = null),
            ),
          ),
        Expanded(
          child: CaptureInboxList(
            controller: _inbox,
            masonry: _masonry,
            reserveBottomSpace:
                _inbox.selectedIds.isNotEmpty || _activeToast != null,
            buildCard: _buildCaptureCard,
          ),
        ),
      ],
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 720;
        if (narrow) {
          if (detail == null) return mainColumn();
          return _buildDetailPane(showBackButton: true);
        }
        final detailWidth = constraints.maxWidth >= 1024
            ? (constraints.maxWidth * 0.40).clamp(420.0, 640.0)
            : (constraints.maxWidth * 0.45).clamp(360.0, 440.0);
        return Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: mainColumn()),
            if (detail != null) ...[
              VerticalDivider(
                width: 1,
                thickness: 1,
                color: kb.line.withValues(alpha: 0.75),
              ),
              SizedBox(
                width: detailWidth,
                child: _buildDetailPane(showBackButton: false),
              ),
            ],
          ],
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

    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: kb.paper,
          border: Border(
            bottom: BorderSide(color: kb.line.withValues(alpha: 0.7)),
          ),
        ),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 580;
            final reserveCollapsedExpand =
                widget.hideSidebar && widget.sidebarHeader != null;
            return Row(
              children: [
                const WorkspaceMobileDrawerButton(),
                if (reserveCollapsedExpand) ...[
                  const MacTrafficLightSpacer(),
                  const SizedBox(width: 44),
                ],
                Text(
                  viewTitle,
                  style: kb.serifTextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
                ),
                if (activeFilterLabels.isNotEmpty && !compact) ...[
                  const SizedBox(width: 8),
                  for (final label in activeFilterLabels) ...[
                    KbStatusPill(label: label, tone: KbStatusTone.primary),
                    const SizedBox(width: 6),
                  ],
                ],
                const Spacer(),
                if (view == 'random')
                  CaptureEditorialButton(
                    label: '换一批',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: _inbox.loading
                        ? null
                        : () => _inbox.applySearch(refresh: true),
                  )
                else if (!compact)
                  CaptureEditorialButton(
                    label: '随便看看',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: _inbox.loading
                        ? null
                        : () => _inbox.setFilters(view: 'random'),
                  ),
                const SizedBox(width: 8),
                CaptureSegmentedControl<bool>(
                  value: _masonry,
                  semanticLabel: '布局视图',
                  options: [
                    (
                      value: true,
                      label: '瀑布流',
                      icon: compact ? null : LucideIcons.layoutGrid,
                    ),
                    (
                      value: false,
                      label: '时间流',
                      icon: compact ? null : LucideIcons.list,
                    ),
                  ],
                  onChanged: _changeLayout,
                ),
                const SizedBox(width: 6),
                IconButton(
                  onPressed: () {
                    _refreshSidebar();
                    _inbox.applySearch(refresh: true);
                  },
                  icon: Icon(
                    LucideIcons.refreshCw,
                    size: 15,
                    color: _inbox.loading ? kb.primary : kb.fgMuted,
                  ),
                  tooltip: '刷新',
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 30,
                    minHeight: 30,
                  ),
                  padding: EdgeInsets.zero,
                ),
                const SizedBox(width: 4),
                CaptureEditorialButton(
                  label: '收集',
                  icon: LucideIcons.plus,
                  primary: true,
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
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (!sidebar)
            _dropdownPill(
              context,
              child: DropdownButton<String>(
                value: _inbox.view,
                isDense: true,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                dropdownColor: kb.surface,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('全部')),
                  DropdownMenuItem(value: 'pinned', child: Text('置顶')),
                  DropdownMenuItem(value: 'random', child: Text('随便看看')),
                  DropdownMenuItem(value: 'archived', child: Text('归档')),
                  DropdownMenuItem(value: 'trashed', child: Text('回收站')),
                ],
                onChanged: (v) {
                  if (v != null) {
                    _inbox.setFilters(view: v, clearSelection: true);
                  }
                },
              ),
            ),
          if (!sidebar)
            _dropdownPill(
              context,
              child: DropdownButton<String>(
                value: _inbox.kind,
                isDense: true,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                dropdownColor: kb.surface,
                items: const [
                  DropdownMenuItem(value: '', child: Text('所有类型')),
                  DropdownMenuItem(value: 'note', child: Text('文字')),
                  DropdownMenuItem(value: 'link', child: Text('链接')),
                  DropdownMenuItem(value: 'quote', child: Text('引用')),
                  DropdownMenuItem(value: 'image', child: Text('图片')),
                ],
                onChanged: (v) => _inbox.setFilters(kind: v ?? ''),
              ),
            ),
          CaptureInboxSearchField(controller: _inbox),
          if (!sidebar)
            SizedBox(
              width: 136,
              child: TextField(
                controller: _inbox.tagFilter,
                onSubmitted: (_) => _inbox.applySearch(refresh: true),
                style: kb.uiTextStyle(fontSize: 12.5),
                decoration: InputDecoration(
                  labelText: '标签',
                  isDense: true,
                  filled: true,
                  fillColor: kb.surface,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 7,
                  ),
                ),
              ),
            ),
          if (!sidebar)
            IconButton(
              onPressed: () => _inbox.applySearch(refresh: true),
              icon: Icon(LucideIcons.search, size: 15, color: kb.fgMuted),
              tooltip: '应用筛选',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
        ],
      ),
    );
  }

  Widget _dropdownPill(BuildContext context, {required Widget child}) {
    final kb = context.kb;
    return Container(
      height: 30,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusControl,
        boxShadow: kb.shadowCard,
      ),
      alignment: Alignment.center,
      child: DropdownButtonHideUnderline(child: child),
    );
  }

  Widget _buildCaptureCard(Map<String, dynamic> card) {
    final id = card['id'] as String;
    final selected = _inbox.selectedIds;
    return CaptureCardTile(
      item: card,
      opened: detail?['id'] == id,
      multiSelected: selected.contains(id),
      selectionMode: selected.isNotEmpty,
      busy: busy,
      loadAsset: _readAsset,
      onTap: () => select(id),
      onToggleSelect: () => _inbox.toggleSelection(id),
      onAction: (action) => _runCardAction(card, action),
      onOpenLink: _openCaptureLink,
      onOpenDocument: widget.onOpenDocument,
      onFilterTag: _inbox.toggleTagFilter,
      onRemoveTag: (name) => _removeCaptureTag(id, name),
    );
  }

  Widget _buildDetailPane({required bool showBackButton}) {
    final card = detail!;
    final previous = _neighbour(-1);
    final next = _neighbour(1);
    return CaptureDetailPane(
      card: card,
      busy: busy,
      entrySaving: entrySaving,
      linkReader: linkReader,
      showBackButton: showBackButton,
      hasPrevious: previous != null,
      hasNext: next != null,
      activeImageId: _activeImageId,
      titleController: _title,
      titleFocus: _titleFocus,
      titleDirty: _titleDirty,
      titleProblem: _titleProblem,
      titleConflict: _titleConflict,
      titleSaved: _titleSaved,
      titleSaving: _titleWrite != null,
      tagController: tag,
      tagFocus: _tagFocus,
      tagSuggestions: _scopedTags,
      entryController: entry,
      loadAsset: _readAsset,
      onRetryAsset: (id) => setState(() => assetReads.remove(id)),
      onSelectImage: (id) => setState(() => _activeImageId = id),
      onClose: _closeDetail,
      onPrevious: previous == null ? null : () => select(previous),
      onNext: next == null ? null : () => select(next),
      onCopyMarkdown: () => _copyMarkdown(card),
      onToggleLinkReader: (value) => setState(() => linkReader = value),
      onTitleChanged: () {
        if (!_titleConflict && (_titleSaved || _titleProblem != null)) {
          setState(() {
            _titleSaved = false;
            _titleProblem = null;
          });
        }
      },
      onCommitTitle: _commitTitle,
      onCancelTitleEdit: _cancelTitleEdit,
      onSaveTitle: _saveTitle,
      onReadLatestTitle: _readLatestTitle,
      onOpenLink: _openCaptureLink,
      onOpenDocument: widget.onOpenDocument,
      onOpenAgent: () => widget.onOpenAgent(card['id'] as String),
      onPromote: promote,
      onCardAction: (selection) => _runCardAction(card, selection),
      onRefreshSnapshot: () => action(
        (id) => repo.mutate('POST', id, '/refresh-snapshot'),
        onSuccess: (_, _) => _startDetailPolling(),
      ),
      onReEnrich: () => action(
        (id) => repo.mutate('POST', id, '/re-enrich'),
        onSuccess: (_, _) => _startDetailPolling(),
      ),
      onAddTag: (raw) => unawaited(_addDetailTag(raw)),
      onRemoveTag: (name) => _removeCaptureTag(card['id'] as String, name),
      onAddEntry: _addEntry,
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
