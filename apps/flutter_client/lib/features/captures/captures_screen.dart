import 'dart:async';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_staggered_grid_view/flutter_staggered_grid_view.dart';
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
import 'capture_detail_pane.dart';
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

  final quickText = TextEditingController();
  final quickTagInput = TextEditingController();
  final manualQuickTags = <String>[];
  final dismissedQuickTags = <String>{};
  String _quickTextValue = '';
  final quickFocus = FocusNode();
  final quickFiles = <CaptureDraftFile>[];
  String? _quickConfirmation;
  Timer? _quickConfirmTimer;

  bool get hasQuickDraft =>
      quickText.text.trim().isNotEmpty ||
      quickFiles.isNotEmpty ||
      manualQuickTags.isNotEmpty ||
      quickTagInput.text.trim().isNotEmpty;

  final search = TextEditingController();
  final _searchFocus = FocusNode();
  Timer? _searchDelay;
  (String, bool) _observedSearch = ('', false);
  String _appliedSearch = '';
  static const _maxSearchCodePoints = 200;

  final tagFilter = TextEditingController();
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

  List<dynamic> items = [];
  Map<String, dynamic>? detail;
  final Set<String> _selectedIds = <String>{};

  String view = 'all', kind = '';
  static const _layoutKey = 'captures.masonry';
  late final _layoutPreferences =
      widget.layoutPreferences ?? SharedPreferencesAsync();
  bool _masonry = true, _layoutChanged = false;
  Map<String, dynamic>? _nextPageQuery;

  String? error;
  bool loading = false,
      busy = false,
      entrySaving = false,
      quickSaving = false,
      quickReading = false,
      dragging = false;
  String? quickError;
  bool linkReader = false;
  String? _activeImageId;
  bool _confirmingDiscard = false;

  Timer? _detailPoll;
  Timer? _listPoll;
  String? _openingCaptureId;
  static const _pollInterval = Duration(milliseconds: 2500);

  CaptureToastNotice? _activeToast;
  Timer? _toastTimer;
  int _toastSeq = 0;

  int generation = 0, detailGeneration = 0;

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
    _detailPoll?.cancel();
    setState(() {
      detailGeneration++;
      detail = null;
      _activeImageId = null;
      _resetTitle('');
    });
    _startListPolling();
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

  String? _neighbour(int offset) {
    final id = detail?['id'];
    if (id == null) return null;
    final index = items.indexWhere((row) => row['id'] == id);
    final target = index + offset;
    if (index < 0 || target < 0 || target >= items.length) return null;
    return items[target]['id'] as String;
  }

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
      quickTagInput,
      search,
      tagFilter,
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
        _selectedIds.isNotEmpty) {
      setState(() => _selectedIds.clear());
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
        items = items.where((row) => row['id'] != id).toList();
        _selectedIds.remove(id);
        if (detail?['id'] == id) {
          _detailPoll?.cancel();
          detailGeneration++;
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
    quickText.addListener(_quickTextChanged);
    search.addListener(_searchChanged);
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
    unawaited(_restoreLayout());
    _refreshSidebar();
    load();
    if (widget.initialCaptureId case final id?) select(id);
  }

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
      setState(() {
        if (nextView != null) view = nextView;
        if (nextKind != null) kind = nextKind;
        if (nextTag != null) tagFilter.text = nextTag;
        _selectedIds.clear();
      });
      _applySearch(refresh: true);
    } finally {
      if (mounted) setState(() => _changingSidebar = false);
    }
  }

  @override
  void dispose() {
    _detailPoll?.cancel();
    _listPoll?.cancel();
    _sidebarRefresh?.cancel();
    _toastTimer?.cancel();
    _quickConfirmTimer?.cancel();
    quickText.removeListener(_quickTextChanged);
    quickText.dispose();
    quickTagInput.dispose();
    quickFocus.dispose();
    _searchDelay?.cancel();
    search.removeListener(_searchChanged);
    search.dispose();
    _searchFocus.dispose();
    tagFilter.dispose();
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

  void _searchChanged() {
    final current = (search.text.trim(), _isComposing(search));
    if (current == _observedSearch) return;
    _observedSearch = current;
    _searchDelay?.cancel();
    final (query, composing) = current;
    if (composing ||
        query == _appliedSearch ||
        query.runes.length > _maxSearchCodePoints) {
      return;
    }
    _searchDelay = Timer(const Duration(milliseconds: 220), _applySearch);
  }

  void _applySearch({bool refresh = false}) {
    _searchDelay?.cancel();
    final input = search.text.trim();
    final ready =
        !_isComposing(search) && input.runes.length <= _maxSearchCodePoints;
    if (!refresh && (!ready || input == _appliedSearch)) return;
    if (ready) _appliedSearch = input;
    unawaited(load());
  }

  void _clearSearch() {
    search.clear();
    _applySearch();
    _searchFocus.requestFocus();
  }

  KeyEventResult _searchKeys(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent ||
        event.logicalKey != LogicalKeyboardKey.escape ||
        search.text.isEmpty ||
        _isComposing(search)) {
      return KeyEventResult.ignored;
    }
    _clearSearch();
    return KeyEventResult.handled;
  }

  Future<void> load({bool more = false}) async {
    final next = _nextPageQuery;
    if (more && (next == null || loading)) return;
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    final token = ++generation;
    final api = widget.api;
    bool current() =>
        mounted &&
        token == generation &&
        widget.api == api &&
        widget.authenticatedScope?.call() == scope;
    _listPoll?.cancel();
    final query = more
        ? next!
        : <String, dynamic>{
            'view': view,
            'limit': 24,
            if (kind.isNotEmpty) 'kind': kind,
            if (_appliedSearch.isNotEmpty) 'q': _appliedSearch,
            if (tagFilter.text.trim().isNotEmpty) 'tag': tagFilter.text.trim(),
          };
    setState(() {
      loading = true;
      error = null;
      if (!more) _nextPageQuery = null;
    });
    try {
      final page = await repo.list(query);
      if (!current()) return;
      final nextItems = more
          ? [...items, ...page['items'] as List]
          : List.from(page['items'] as List);
      final validIds = {
        for (final row in nextItems.whereType<Map>())
          if (row['id'] is String) row['id'] as String,
      };
      setState(() {
        items = nextItems;
        _selectedIds.removeWhere((id) => !validIds.contains(id));
        final cursor = page['nextCursor'];
        _nextPageQuery = query['view'] == 'random' || cursor is! String
            ? null
            : {...query, 'cursor': cursor};
      });
    } catch (e) {
      if (current()) setState(() => error = '加载失败：$e');
    } finally {
      if (mounted && token == generation) {
        setState(() => loading = false);
        if (current()) _startListPolling();
      }
    }
  }

  Future<void> select(String id) async {
    if (detail?['id'] == id && (_hasDetailInput || busy)) return;
    if (detail != null &&
        detail?['id'] != id &&
        !await _allowDetailDeparture()) {
      return;
    }
    final scope = widget.authenticatedScope?.call();
    if (!mounted || (widget.authenticatedScope != null && scope == null)) {
      return;
    }
    _detailPoll?.cancel();
    if (detail?['id'] != id) _activeImageId = null;
    final token = ++detailGeneration;
    _openingCaptureId = id;
    setState(() {
      detail = null;
      _resetTitle('');
      error = null;
    });
    try {
      final value = await repo.get(id);
      if (mounted &&
          token == detailGeneration &&
          widget.authenticatedScope?.call() == scope) {
        setState(() {
          detail = value;
          _replaceListedCard(value);
          _resetTitle(_serverTitle(value));
          linkReader = captureHasReadableSnapshot(value);
        });
        _startDetailPolling();
        if (value['trashedAt'] == null) unawaited(_loadCaptureTags());
      }
    } catch (e) {
      if (mounted &&
          token == detailGeneration &&
          widget.authenticatedScope?.call() == scope) {
        setState(() => error = '读取失败：$e');
      }
    } finally {
      if (mounted && token == detailGeneration) {
        _openingCaptureId = null;
        _startListPolling();
      }
    }
  }

  Iterable<Map> _pendingListCards() => items.whereType<Map>().where(
    (card) =>
        card['id'] is String &&
        card['id'] != detail?['id'] &&
        card['id'] != _openingCaptureId &&
        captureIsPending(card),
  );

  void _startListPolling() {
    final scope = widget.authenticatedScope?.call();
    if ((_listPoll?.isActive ?? false) ||
        loading ||
        (widget.authenticatedScope != null && scope == null) ||
        _pendingListCards().isEmpty) {
      return;
    }
    final api = widget.api;
    final token = generation;
    final reading = <String>{};
    _listPoll = Timer.periodic(_pollInterval, (timer) {
      bool current() =>
          mounted &&
          timer.isActive &&
          generation == token &&
          widget.api == api &&
          widget.authenticatedScope?.call() == scope;
      final pending = _pendingListCards().take(5).toList();
      if (!current() || pending.isEmpty || timer.tick > 16) {
        timer.cancel();
        return;
      }
      if (busy) return;
      for (final before in pending) {
        final id = before['id'] as String;
        if (!reading.add(id)) continue;
        unawaited(() async {
          try {
            final fresh = await repo.get(id);
            if (current() &&
                !busy &&
                fresh['id'] == id &&
                detail?['id'] != id &&
                _openingCaptureId != id &&
                items.any((card) => identical(card, before))) {
              setState(() => _replaceListedCard(fresh));
            }
          } catch (_) {
            // Retry pending cards within the current polling window.
          } finally {
            reading.remove(id);
          }
        }());
      }
    });
  }

  void _replaceListedCard(Map<String, dynamic> fresh) {
    final id = fresh['id'];
    final index = items.indexWhere((card) => card['id'] == id);
    if (index < 0 ||
        (fresh['revision'] as int) < (items[index]['revision'] as int)) {
      return;
    }
    if (widget.sidebarHeader != null) {
      final before = items[index] as Map<String, dynamic>;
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
    final trashed = fresh['trashedAt'] != null;
    final archived = fresh['archived'] == true;
    final visible = switch (view) {
      'trashed' => trashed,
      'archived' => !trashed && archived,
      'pinned' => !trashed && !archived && fresh['pinned'] == true,
      _ => !trashed && !archived,
    };
    if (!visible) {
      items = [...items]..removeAt(index);
      _selectedIds.remove(id);
      return;
    }
    final summary = Map<String, dynamic>.of(fresh);
    if (summary.remove('entries') case final List entries) {
      summary['latestEntry'] = entries.lastOrNull;
    }
    if (summary['snapshot'] case final Map snapshot) {
      summary['snapshot'] = {...snapshot}..remove('readableMarkdown');
    }
    items = [...items]..[index] = summary;
  }

  void _startDetailPolling() {
    _detailPoll?.cancel();
    final id = detail?['id'] as String?;
    final scope = widget.authenticatedScope?.call();
    if (id == null ||
        !captureIsPending(detail) ||
        (widget.authenticatedScope != null && scope == null)) {
      return;
    }
    final token = detailGeneration;
    final api = widget.api;
    var inFlight = false;
    _detailPoll = Timer.periodic(_pollInterval, (timer) async {
      bool current() =>
          mounted &&
          timer.isActive &&
          detailGeneration == token &&
          widget.api == api &&
          widget.authenticatedScope?.call() == scope;
      final before = detail;
      if (!current() || !captureIsPending(before) || timer.tick > 24) {
        timer.cancel();
        return;
      }
      if (busy || inFlight || before == null) return;
      inFlight = true;
      try {
        final fresh = await repo.get(id);
        if (!current() ||
            busy ||
            !identical(detail, before) ||
            fresh['id'] != id ||
            (fresh['revision'] as int) < (before['revision'] as int)) {
          return;
        }
        setState(() {
          _applyDetail(fresh);
          if (!captureHasReadableSnapshot(before) &&
              captureHasReadableSnapshot(fresh)) {
            linkReader = true;
          }
          _replaceListedCard(fresh);
        });
        if (!captureIsPending(fresh)) timer.cancel();
      } catch (_) {
        // Background reads retry within the same polling window.
      } finally {
        inFlight = false;
      }
    });
  }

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
    if (busy || _selectedIds.isEmpty) return;
    final targets = [
      for (final row in items.whereType<Map>())
        if (_selectedIds.contains(row['id'])) Map<String, dynamic>.from(row),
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
      setState(() => _selectedIds.clear());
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
    if (_selectedIds.isEmpty || _selectedIds.length > 5) return;
    final firstId = _selectedIds.first;
    setState(() => _selectedIds.clear());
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

  Future<void> addQuickFiles(List<XFile> files) async {
    if (quickSaving || quickReading || files.isEmpty) return;
    setState(() => quickReading = true);
    try {
      await _stageQuickFiles(files);
    } finally {
      if (mounted) setState(() => quickReading = false);
    }
  }

  Future<void> _stageQuickFiles(List<XFile> files) async {
    if (quickFiles.length + files.length > 20) {
      if (mounted) setState(() => quickError = '最多添加 20 个附件');
      return;
    }
    try {
      final next = <CaptureDraftFile>[];
      for (final file in files) {
        final size = await file.length();
        if (size <= 0 || size > 6 * 1024 * 1024) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        final bytes = await file.readAsBytes();
        if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
          throw StateError('请选择不超过 6 MiB 的非空附件');
        }
        next.add(CaptureDraftFile(file)..bytes = bytes);
      }
      if (mounted) {
        setState(() {
          quickFiles.addAll(next);
          quickError = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => quickError = '无法读取附件：$e');
    }
  }

  Future<void> _pasteQuick() async {
    if (quickSaving || quickReading) return;
    setState(() => quickReading = true);
    try {
      final bytes = await (widget.clipboardImage ?? readClipboardImage)();
      if (!mounted) return;
      if (bytes != null) {
        await _stageQuickFiles([
          XFile.fromData(
            bytes,
            name: '截图.png',
            path: '截图.png',
            mimeType: 'image/png',
          ),
        ]);
      } else {
        final data = await Clipboard.getData(Clipboard.kTextPlain);
        if (!mounted || data?.text == null || !quickFocus.hasFocus) return;
        final value = quickText.value;
        final selection = value.selection.isValid
            ? value.selection
            : TextSelection.collapsed(offset: value.text.length);
        final content = value.text.replaceRange(
          selection.start,
          selection.end,
          data!.text!,
        );
        quickText.value = TextEditingValue(
          text: content,
          selection: TextSelection.collapsed(
            offset: selection.start + data.text!.length,
          ),
        );
      }
    } catch (e) {
      if (mounted) setState(() => quickError = '无法读取剪贴板图片：$e');
    } finally {
      if (mounted) setState(() => quickReading = false);
    }
  }

  Future<void> _dropQuick(DropDoneDetails details) async {
    if (!mounted || quickSaving || quickReading) return;
    setState(() {
      dragging = false;
      quickReading = true;
    });
    if (details.files.any((file) => file is DropItemDirectory)) {
      if (mounted) {
        setState(() {
          quickError = '请拖入文件，暂不支持文件夹';
          quickReading = false;
        });
      }
      return;
    }
    final bookmarks = <Uint8List>[];
    try {
      for (final file in details.files) {
        final bookmark = file.extraAppleBookmark;
        if (bookmark != null && bookmark.isNotEmpty) {
          if (!await DesktopDrop.instance.startAccessingSecurityScopedResource(
            bookmark: bookmark,
          )) {
            throw StateError('无法访问拖入的文件');
          }
          bookmarks.add(bookmark);
        }
      }
      await _stageQuickFiles(details.files);
    } catch (e) {
      if (mounted) setState(() => quickError = '无法读取拖入的文件：$e');
    } finally {
      for (final bookmark in bookmarks) {
        try {
          await DesktopDrop.instance.stopAccessingSecurityScopedResource(
            bookmark: bookmark,
          );
        } catch (_) {
          // Each scope must be released independently, even if another fails.
        }
      }
      if (mounted) setState(() => quickReading = false);
    }
  }

  List<String> get quickTags => mergeCaptureTags(
    extractInlineTags(quickText.text),
    dismissedQuickTags,
    manualQuickTags,
  );

  void _quickTextChanged() {
    if (quickText.text == _quickTextValue) return;
    _quickTextValue = quickText.text;
    if (mounted) setState(() {});
  }

  void _addQuickTag([String? explicitTag]) {
    if (explicitTag == null && _isComposing(quickTagInput)) return;
    final name = normalizeCaptureTag(explicitTag ?? quickTagInput.text);
    if (name == null) {
      setState(() => quickError = '标签不能包含空格且最多 50 个字符。');
      return;
    }
    final lower = name.toLowerCase();
    if (quickTags.length >= 20 &&
        !quickTags.any((tag) => tag.toLowerCase() == lower)) {
      setState(() => quickError = '每张卡片最多添加 20 个标签。');
      return;
    }
    setState(() {
      dismissedQuickTags.remove(lower);
      if (!extractInlineTags(quickText.text)
              .any((tag) => tag.toLowerCase() == lower) &&
          !manualQuickTags.any((tag) => tag.toLowerCase() == lower)) {
        manualQuickTags.add(name);
      }
      if (explicitTag == null) quickTagInput.clear();
      quickError = null;
    });
  }

  void _removeQuickTag(String value) {
    final lower = value.toLowerCase();
    setState(() {
      manualQuickTags.removeWhere((tag) => tag.toLowerCase() == lower);
      if (extractInlineTags(quickText.text)
          .any((tag) => tag.toLowerCase() == lower)) {
        dismissedQuickTags.add(lower);
      }
    });
  }

  Future<void> _submitQuick() async {
    final input = quickText.text;
    final tags = quickTags;
    if (quickTagInput.text.trim().isNotEmpty) {
      setState(() => quickError = '请先添加或清空标签输入。');
      return;
    }
    if ((input.trim().isEmpty && quickFiles.isEmpty) ||
        quickSaving ||
        quickReading) {
      return;
    }
    if (_captureLengthError(input) case final problem?) {
      setState(() => quickError = problem);
      return;
    }
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    bool current() => mounted && widget.authenticatedScope?.call() == scope;
    setState(() {
      quickSaving = true;
      quickError = null;
    });
    try {
      final assetIds = await _uploadCaptureFiles(quickFiles, current);
      if (assetIds == null) return;
      await repo.create(rawText: input, assetIds: assetIds, tags: tags);
      if (!current()) return;
      _clearQuickDraft();
      _flashQuickConfirmation('已收集到收集箱');
      _refreshSidebar();
      await load();
      if (mounted) quickFocus.requestFocus();
    } catch (e) {
      if (current()) setState(() => quickError = '保存结果未确认，请保留内容并重试：$e');
    } finally {
      if (mounted) setState(() => quickSaving = false);
    }
  }

  void _flashQuickConfirmation(String message) {
    _quickConfirmTimer?.cancel();
    setState(() => _quickConfirmation = message);
    _quickConfirmTimer = Timer(const Duration(seconds: 3), () {
      if (mounted) setState(() => _quickConfirmation = null);
    });
  }

  static String? _captureLengthError(
    String raw, {
    String title = '',
    String entry = '',
  }) {
    if (raw.runes.length > 20000) return '正文最多 20000 字。';
    if (title.runes.length > 300) return '自定义标题最多 300 字。';
    if (entry.runes.length > 10000) return '首条追记最多 10000 字。';
    return null;
  }

  Future<List<String>?> _uploadCaptureFiles(
    List<CaptureDraftFile> files,
    bool Function() current,
  ) async {
    for (final file in files) {
      if (!current()) return null;
      if (file.assetId != null) continue;
      final bytes = file.bytes ??= await file.file.readAsBytes();
      if (!current()) return null;
      if (bytes.isEmpty || bytes.length > 6 * 1024 * 1024) {
        throw StateError('请选择不超过 6 MiB 的非空附件');
      }
      final mime = file.resolvedMimeType;
      final uploaded = await assets.upload(
        filename: file.file.name,
        mimeType: mime,
        bytes: bytes,
        kind: mime.startsWith('image/') ? 'image' : 'attachment',
        operationId: file.operationId,
      );
      if (!current()) return null;
      file.assetId = uploaded['id'] as String;
    }
    return current() ? [for (final file in files) file.assetId!] : null;
  }

  void _clearQuickDraft() {
    quickText.clear();
    setState(() {
      quickFiles.clear();
      manualQuickTags.clear();
      dismissedQuickTags.clear();
      quickTagInput.clear();
      quickError = null;
    });
  }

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

  Future<void> createDialog({bool fromQuick = false}) async {
    if (!(ModalRoute.of(context)?.isCurrent ?? true) ||
        (fromQuick &&
            (quickSaving ||
                quickReading ||
                _isComposing(quickText) ||
                _isComposing(quickTagInput)))) {
      return;
    }
    final scope = widget.authenticatedScope?.call();
    if (widget.authenticatedScope != null && scope == null) return;
    final initialQuick = fromQuick ? quickText.text : '';
    final text = TextEditingController(text: initialQuick),
        url = TextEditingController(),
        title = TextEditingController(),
        firstEntry = TextEditingController(),
        formTag = TextEditingController(
          text: fromQuick ? quickTagInput.text : '',
        );
    final manualTags = <String>[if (fromQuick) ...manualQuickTags];
    final dismissedTags = <String>{if (fromQuick) ...dismissedQuickTags};
    List<String> formTags() => mergeCaptureTags(
      extractInlineTags(text.text),
      dismissedTags,
      manualTags,
    );
    var saving = false;
    String? problem;
    final files = <CaptureDraftFile>[if (fromQuick) ...quickFiles];

    void addFormTag(StateSetter update) {
      if (_isComposing(formTag)) return;
      final name = normalizeCaptureTag(formTag.text);
      if (name == null) {
        update(() => problem = '标签不能包含空格且最多 50 个字符。');
        return;
      }
      final lower = name.toLowerCase();
      if (formTags().length >= 20 &&
          !formTags().any((tag) => tag.toLowerCase() == lower)) {
        update(() => problem = '每张卡片最多添加 20 个标签。');
        return;
      }
      update(() {
        dismissedTags.remove(lower);
        if (!extractInlineTags(text.text)
                .any((tag) => tag.toLowerCase() == lower) &&
            !manualTags.any((tag) => tag.toLowerCase() == lower)) {
          manualTags.add(name);
        }
        formTag.clear();
        problem = null;
      });
    }

    await _showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, update) {
          final kb = context.kb;
          return AlertDialog(
            title: Text(
              '快速收集',
              style: kb.uiTextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            scrollable: true,
            content: SizedBox(
              width: 520,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: text,
                    maxLines: 5,
                    minLines: 3,
                    readOnly: saving,
                    onChanged: (_) => update(() {}),
                    decoration: const InputDecoration(labelText: '文字'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: url,
                    readOnly: saving,
                    decoration: const InputDecoration(labelText: '链接（可选）'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: title,
                    readOnly: saving,
                    decoration: const InputDecoration(labelText: '自定义标题'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: firstEntry,
                    readOnly: saving,
                    minLines: 2,
                    maxLines: 4,
                    decoration: const InputDecoration(labelText: '首条追记'),
                  ),
                  const SizedBox(height: 12),
                  if (formTags().isNotEmpty) ...[
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final name in formTags())
                          CaptureTagChip(
                            label: name,
                            active: true,
                            deleteTooltip: '移除标签：$name',
                            onDelete: saving
                                ? null
                                : () => update(() {
                                    final lower = name.toLowerCase();
                                    manualTags.removeWhere(
                                      (tag) => tag.toLowerCase() == lower,
                                    );
                                    if (extractInlineTags(text.text).any(
                                      (tag) => tag.toLowerCase() == lower,
                                    )) {
                                      dismissedTags.add(lower);
                                    }
                                  }),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                  ],
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: formTag,
                          enabled: !saving,
                          textInputAction: TextInputAction.done,
                          decoration: const InputDecoration(
                            labelText: '添加表单标签',
                          ),
                          onSubmitted: (_) => addFormTag(update),
                        ),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        onPressed: saving ? null : () => addFormTag(update),
                        icon: const Icon(LucideIcons.plus, size: 16),
                        tooltip: '添加表单标签',
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      for (final file in files)
                        CaptureTagChip(
                          label: file.file.name,
                          prefix: '',
                          deleteTooltip: '移除附件 ${file.file.name}',
                          onDelete: saving
                              ? null
                              : () => update(() => files.remove(file)),
                        ),
                      TextButton.icon(
                        onPressed: saving
                            ? null
                            : () async {
                                final selected = await openFiles();
                                if (!dialogContext.mounted) return;
                                update(() {
                                  final exceedsLimit =
                                      selected.length + files.length > 20;
                                  for (final f in selected) {
                                    if (files.length < 20) {
                                      files.add(CaptureDraftFile(f));
                                    }
                                  }
                                  if (exceedsLimit) {
                                    problem = '最多添加 20 个附件';
                                  }
                                });
                              },
                        icon: const Icon(LucideIcons.paperclip, size: 14),
                        label: const Text('添加图片或文件'),
                      ),
                    ],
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
                        if (saving ||
                            [
                              text,
                              url,
                              title,
                              firstEntry,
                              formTag,
                            ].any(_isComposing)) {
                          return;
                        }
                        if (formTag.text.trim().isNotEmpty) {
                          update(() => problem = '请先添加或清空标签输入。');
                          return;
                        }
                        final raw = text.text;
                        final source = url.text.trim();
                        final customTitle = title.text;
                        final entryBody = firstEntry.text;
                        final tags = formTags();
                        if (raw.trim().isEmpty &&
                            source.isEmpty &&
                            files.isEmpty) {
                          update(() => problem = '请输入文字、链接或选择文件');
                          return;
                        }
                        final validation = _captureLengthError(
                          raw,
                          title: customTitle,
                          entry: entryBody,
                        );
                        if (validation != null ||
                            (source.isNotEmpty &&
                                (source.length > 4096 ||
                                    captureHttpUri(source) == null))) {
                          update(
                            () => problem =
                                validation ?? '请输入有效的 HTTP 或 HTTPS 链接。',
                          );
                          return;
                        }
                        bool current() =>
                            mounted &&
                            dialogContext.mounted &&
                            (ModalRoute.of(dialogContext)?.isCurrent ??
                                false) &&
                            widget.authenticatedScope?.call() == scope;
                        if (!current()) return;
                        update(() {
                          saving = true;
                          problem = null;
                        });
                        try {
                          final assetIds = await _uploadCaptureFiles(
                            files,
                            current,
                          );
                          if (assetIds == null) return;
                          final result = await repo.create(
                            rawText: raw,
                            sourceUrl: source,
                            title: customTitle.trim(),
                            entry: entryBody.trim(),
                            assetIds: assetIds,
                            tags: tags,
                          );
                          if (!dialogContext.mounted || !current()) return;
                          Navigator.pop(dialogContext);
                          if (fromQuick && quickText.text == initialQuick) {
                            _clearQuickDraft();
                          }
                          _refreshSidebar();
                          await load();
                          final id = result['id'];
                          if (mounted &&
                              widget.authenticatedScope?.call() == scope &&
                              id is String) {
                            await select(id);
                          }
                        } catch (e) {
                          if (current()) {
                            update(() {
                              saving = false;
                              problem = '保存结果未确认，请重试：$e';
                            });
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
    text.dispose();
    url.dispose();
    title.dispose();
    firstEntry.dispose();
    formTag.dispose();
  }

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
              child: _selectedIds.isEmpty
                  ? const SizedBox.shrink()
                  : CaptureBatchBar(
                      selectedCount: _selectedIds.length,
                      trashedView: view == 'trashed',
                      busy: busy,
                      onOrganizeWithAgent: _organizeSelectedWithAgent,
                      onArchiveSelected: () =>
                          _runBatchAction(CaptureCardAction.archive),
                      onTrashSelected: () =>
                          _runBatchAction(CaptureCardAction.trash),
                      onRestoreSelected: () =>
                          _runBatchAction(CaptureCardAction.restore),
                      onClear: () => setState(() => _selectedIds.clear()),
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
                    view: view,
                    kind: kind,
                    tag: tagFilter.text,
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
                tagController: quickTagInput,
                focusNode: quickFocus,
                files: quickFiles,
                tags: quickTags,
                availableTags: _scopedTags,
                saving: quickSaving,
                reading: quickReading,
                dragging: dragging,
                dropEnabled: ModalRoute.of(context)?.isCurrent ?? true,
                error: quickError,
                confirmationMessage: _quickConfirmation,
                onDragChanged: (active) => setState(() => dragging = active),
                onDropDone: _dropQuick,
                onPaste: _pasteQuick,
                onSubmit: _submitQuick,
                onPickFiles: () async {
                  final selected = await openFiles();
                  if (mounted) await addQuickFiles(selected);
                },
                onRemoveFile: (file) => setState(() => quickFiles.remove(file)),
                onAddTag: _addQuickTag,
                onPickTag: (name) => _addQuickTag(name),
                onRemoveTag: _removeQuickTag,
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
        Expanded(child: _captureList()),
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
    final kb = context.kb;
    final viewTitle = captureViewTitle(view);
    final activeFilterLabels = [
      if (kind.isNotEmpty) captureKindLabel(kind),
      if (tagFilter.text.trim().isNotEmpty) '#${tagFilter.text.trim()}',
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
                    onPressed: loading
                        ? null
                        : () => _applySearch(refresh: true),
                  )
                else if (!compact)
                  CaptureEditorialButton(
                    label: '随便看看',
                    icon: LucideIcons.shuffle,
                    compact: true,
                    onPressed: loading
                        ? null
                        : () {
                            setState(() => view = 'random');
                            _applySearch(refresh: true);
                          },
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
                    _applySearch(refresh: true);
                  },
                  icon: Icon(
                    LucideIcons.refreshCw,
                    size: 15,
                    color: loading ? kb.primary : kb.fgMuted,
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
                value: view,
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
                    setState(() {
                      view = v;
                      _selectedIds.clear();
                    });
                    _applySearch(refresh: true);
                  }
                },
              ),
            ),
          if (!sidebar)
            _dropdownPill(
              context,
              child: DropdownButton<String>(
                value: kind,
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
                onChanged: (v) {
                  setState(() => kind = v ?? '');
                  _applySearch(refresh: true);
                },
              ),
            ),
          _searchField(),
          if (!sidebar)
            SizedBox(
              width: 136,
              child: TextField(
                controller: tagFilter,
                onSubmitted: (_) => _applySearch(refresh: true),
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
              onPressed: () => _applySearch(refresh: true),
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

  Widget _searchField() {
    final kb = context.kb;
    return SizedBox(
      width: 224,
      child: Focus(
        canRequestFocus: false,
        onKeyEvent: _searchKeys,
        child: ValueListenableBuilder<TextEditingValue>(
          valueListenable: search,
          builder: (context, value, _) => TextField(
            controller: search,
            focusNode: _searchFocus,
            textInputAction: TextInputAction.search,
            onSubmitted: (_) => _applySearch(),
            style: kb.uiTextStyle(fontSize: 12.5),
            decoration: InputDecoration(
              labelText: '搜索',
              isDense: true,
              filled: true,
              fillColor: kb.surface,
              prefixIcon: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
              prefixIconConstraints: const BoxConstraints(
                minWidth: 32,
                minHeight: 28,
              ),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 7,
              ),
              errorText: !value.composing.isValid || value.composing.isCollapsed
                  ? (value.text.trim().runes.length > _maxSearchCodePoints
                        ? '搜索最多 200 字。'
                        : null)
                  : null,
              suffixIcon: value.text.isEmpty
                  ? null
                  : IconButton(
                      icon: Icon(LucideIcons.x, size: 14, color: kb.fgMuted),
                      tooltip: '清空搜索',
                      onPressed: _clearSearch,
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(
                        minWidth: 26,
                        minHeight: 26,
                      ),
                      padding: EdgeInsets.zero,
                    ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _captureList() => LayoutBuilder(
    key: const ValueKey('capture-list'),
    builder: (context, constraints) {
      final width = (constraints.maxWidth - 32)
          .clamp(0.0, _masonry ? 1080.0 : 760.0)
          .toDouble();
      final inset = (constraints.maxWidth - width) / 2;
      return CustomScrollView(
        key: const PageStorageKey('capture-card-scroll'),
        slivers: [
          SliverPadding(
            padding: EdgeInsets.fromLTRB(
              inset,
              12,
              inset,
              _selectedIds.isNotEmpty || _activeToast != null ? 84 : 28,
            ),
            sliver: _captureCards(width),
          ),
          if (_nextPageQuery != null)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(bottom: 24),
                child: Center(
                  child: CaptureEditorialButton(
                    label: loading ? '加载中…' : '加载更多',
                    busy: loading,
                    onPressed: loading ? null : () => load(more: true),
                  ),
                ),
              ),
            ),
        ],
      );
    },
  );

  Widget _captureCards(double width) {
    final kb = context.kb;
    if (items.isEmpty) {
      if (loading) {
        return SliverToBoxAdapter(
          child: CaptureLoadingSkeleton(masonry: _masonry, width: width),
        );
      }
      final filtered =
          _appliedSearch.isNotEmpty ||
          kind.isNotEmpty ||
          tagFilter.text.trim().isNotEmpty;
      return SliverToBoxAdapter(
        child: KbEmptyState(
          icon: filtered
              ? LucideIcons.search
              : view == 'random'
              ? LucideIcons.shuffle
              : LucideIcons.inbox,
          title: filtered
              ? '没有匹配的收藏'
              : view == 'random'
              ? '暂无可供漫步的收藏'
              : '这里还没有收集',
          description: filtered ? '试试其他关键词、类型或标签。' : '记录文字、链接或文件，稍后再整理',
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 64),
        ),
      );
    }

    Widget buildCard(Map<String, dynamic> card) {
      final id = card['id'] as String;
      return CaptureCardTile(
        item: card,
        opened: detail?['id'] == id,
        multiSelected: _selectedIds.contains(id),
        selectionMode: _selectedIds.isNotEmpty,
        busy: busy,
        loadAsset: _readAsset,
        onTap: () => select(id),
        onToggleSelect: () => setState(() {
          if (!_selectedIds.remove(id)) {
            _selectedIds.add(id);
          }
        }),
        onAction: (action) => _runCardAction(card, action),
        onOpenLink: _openCaptureLink,
        onOpenDocument: widget.onOpenDocument,
        onFilterTag: (name) {
          tagFilter.text =
              tagFilter.text.trim().toLowerCase() == name.toLowerCase()
              ? ''
              : name;
          _applySearch(refresh: true);
        },
        onRemoveTag: (name) => _removeCaptureTag(id, name),
      );
    }

    if (_masonry) {
      return SliverMasonryGrid.count(
        crossAxisCount: width >= 840 ? 3 : (width >= 540 ? 2 : 1),
        crossAxisSpacing: 12,
        mainAxisSpacing: 2,
        childCount: items.length,
        itemBuilder: (context, index) =>
            buildCard(Map<String, dynamic>.from(items[index] as Map)),
      );
    }

    final now = DateTime.now();
    final rows = <(String?, Map<String, dynamic>)>[];
    String? previous;
    for (final item in items) {
      final card = Map<String, dynamic>.from(item as Map);
      final label = captureTimeGroup('${card['createdAt'] ?? ''}', now);
      rows.add((label == previous ? null : label, card));
      previous = label;
    }

    return SliverList.builder(
      itemCount: rows.length,
      itemBuilder: (context, index) {
        final (label, card) = rows[index];
        final tile = buildCard(card);
        if (label == null) return tile;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 12, 2, 8),
              child: Semantics(
                header: true,
                child: Text(
                  label,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: kb.fgFaint,
                  ),
                ),
              ),
            ),
            tile,
          ],
        );
      },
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
