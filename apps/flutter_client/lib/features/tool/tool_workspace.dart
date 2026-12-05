import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart';
import '../../data/api_client.dart';
import '../../data/session.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import '../captures/captures_screen.dart';
import '../documents/document_content.dart';
import '../documents/documents_screen.dart';

enum ToolMode { search, editor, inbox, capture }

class ToolLocation {
  const ToolLocation({
    required this.mode,
    this.query = '',
    this.documentId,
    this.blockId,
  });
  final ToolMode mode;
  final String query;
  final String? documentId, blockId;
}

class ToolWorkspace extends StatefulWidget {
  const ToolWorkspace({
    super.key,
    required this.api,
    required this.initialLocation,
    required this.onOpenDocumentAgent,
    required this.onOpenCaptureAgent,
    this.onLocationChanged,
    this.onOpenDocumentWindow,
    this.authenticatedScope,
  });
  final ApiClient api;
  final Object? Function()? authenticatedScope;
  final ToolLocation initialLocation;
  final ValueChanged<String> onOpenDocumentAgent;
  final ValueChanged<List<String>> onOpenCaptureAgent;
  final ValueChanged<ToolLocation>? onLocationChanged;
  final void Function(String documentId, String? blockId)? onOpenDocumentWindow;
  @override
  ToolWorkspaceState createState() => ToolWorkspaceState();
}

class ToolWorkspaceState extends State<ToolWorkspace> {
  final documents = GlobalKey<DocumentsScreenState>();
  final captures = GlobalKey<CapturesScreenState>();
  final query = TextEditingController();
  late ToolLocation location;
  List<Map<String, dynamic>> results = [];
  Object? _resultsOwner;
  SessionController? _session;
  Object? _observedScope;
  String? error;
  bool loading = false, creating = false, _captureOpened = false;
  String? _createOperation;
  String? _createdDocumentId;
  String? _pendingCapture;
  Object? _pendingCaptureOwner;
  bool _applyingPending = false, _closeChecking = false, _closeLocked = false;
  bool _closeWantsLock = false,
      _closeSkipsPending = false,
      _discardPendingOnLeave = false;
  int _closeGeneration = 0;
  Future<bool>? _closeFuture;
  int _generation = 0;
  String _lastQueued = '';
  bool _wasComposing = false;
  Timer? _debounce;
  CancelToken? _request;

  @override
  void initState() {
    super.initState();
    location = widget.initialLocation;
    query.text = location.query;
    _lastQueued = query.text.trim();
    query.addListener(_inputChanged);
    _loadSearch();
    if (location.mode == ToolMode.capture) _openCaptureAfterFrame();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final session = context.read<SessionController?>();
    if (!identical(session, _session)) {
      _session?.removeListener(_sessionChanged);
      _session = session;
      _observedScope = _accountId;
      _session?.addListener(_sessionChanged);
    }
  }

  void _sessionChanged() {
    final next = _accountId;
    if (next == _observedScope) return;
    _observedScope = next;
    _generation++;
    _request?.cancel();
    _debounce?.cancel();
    _clearStalePending();
    if (!mounted) return;
    setState(() {
      results = [];
      _resultsOwner = null;
      loading = false;
      error = null;
    });
    if (next != null && location.mode == ToolMode.search) _loadSearch();
  }

  @override
  void dispose() {
    _session?.removeListener(_sessionChanged);
    _generation++;
    _debounce?.cancel();
    _request?.cancel();
    query.removeListener(_inputChanged);
    query.dispose();
    super.dispose();
  }

  void _openCaptureAfterFrame() {
    if (_captureOpened) return;
    _captureOpened = true;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (mounted && location.mode == ToolMode.capture) {
        await captures.currentState?.openQuickCapture();
      }
    });
  }

  Object? get _accountId => widget.authenticatedScope?.call();

  void _clearStalePending() {
    if (_pendingCapture != null &&
        _pendingCaptureOwner != _accountId &&
        !(_session?.reauthenticationRequired == true &&
            _session?.account?.id == _pendingCaptureOwner)) {
      _pendingCapture = null;
      _pendingCaptureOwner = null;
      _discardPendingOnLeave = false;
    }
  }

  Future<List<Map<String, dynamic>>> searchForHost(String raw) async {
    final owner = _accountId;
    if (owner == null) return [];
    final text = raw.trim();
    final items = await _fetchSearch(text);
    if (!mounted || _accountId != owner) return [];
    final clean = <Map<String, dynamic>>[];
    for (final item in items) {
      final id = item['documentId'] ?? item['id'];
      if (id is! String || id.isEmpty) continue;
      clean.add({
        'id': id,
        'title': item['title'] is String ? item['title'] : '',
        if (item['snippet'] is String) 'excerpt': item['snippet'],
      });
      if (clean.length == 8) break;
    }
    return clean;
  }

  Future<bool> prefillCapture(String text) async {
    _clearStalePending();
    final owner = _accountId;
    if (owner == null ||
        !mounted ||
        text.trim().isEmpty ||
        text.length > 20000 ||
        _pendingCapture != null ||
        _closeChecking ||
        _closeLocked) {
      return false;
    }
    final capture = captures.currentState;
    if (capture != null &&
        (capture.hasQuickDraft ||
            capture.quickSaving ||
            capture.quickReading)) {
      return false;
    }
    setState(() {
      _pendingCapture = text;
      _pendingCaptureOwner = owner;
    });
    return true;
  }

  Future<void> _applyPendingCapture() async {
    _clearStalePending();
    final owner = _accountId;
    if (owner == null ||
        _pendingCapture == null ||
        _closeChecking ||
        _closeLocked) {
      return;
    }
    final existing = captures.currentState;
    if (existing != null &&
        (existing.hasQuickDraft ||
            existing.quickSaving ||
            existing.quickReading)) {
      setState(() => error = '请先处理当前收集草稿，再加入待收集内容。');
      return;
    }
    if (location.mode != ToolMode.inbox) {
      if (!await _prepareClose(lock: true, skipPending: true)) return;
      if (!mounted) return;
      if (_accountId != owner || _pendingCaptureOwner != owner) {
        await resumeInteraction();
        return;
      }
      _applyingPending = true;
      try {
        _setLocation(const ToolLocation(mode: ToolMode.inbox));
      } finally {
        _applyingPending = false;
      }
      await WidgetsBinding.instance.endOfFrame;
    }
    if (!mounted || _accountId != owner || _pendingCaptureOwner != owner) {
      return;
    }
    final target = captures.currentState;
    if (target == null ||
        target.hasQuickDraft ||
        target.quickSaving ||
        target.quickReading) {
      if (mounted) setState(() => error = '请先处理当前收集草稿，再加入待收集内容。');
      return;
    }
    final value = _pendingCapture;
    if (value == null) return;
    target.quickText.text = value;
    target.quickFocus.requestFocus();
    setState(() {
      _pendingCapture = null;
      _pendingCaptureOwner = null;
      error = null;
    });
  }

  Future<bool> canLeave({bool keepLocked = false}) =>
      prepareClose(lock: keepLocked);
  Future<bool> prepareClose({bool lock = false}) => _prepareClose(lock: lock);

  Future<bool> _prepareClose({
    bool lock = false,
    bool allowCreating = false,
    bool skipPending = false,
  }) {
    _clearStalePending();
    if (_closeLocked) return Future.value(!_closeSkipsPending || skipPending);
    if (_closeFuture case final pending?) {
      if (_closeSkipsPending != skipPending) return Future.value(false);
      _closeWantsLock = _closeWantsLock || lock;
      return pending;
    }
    final generation = _closeGeneration;
    final scope = _accountId;
    _closeWantsLock = lock;
    _closeSkipsPending = skipPending;
    if (mounted) setState(() => _closeChecking = true);
    final completer = Completer<bool>();
    _closeFuture = completer.future;
    () async {
      var allowed = false;
      try {
        allowed = await _canLeave(
          keepLocked: true,
          allowCreating: allowCreating,
        );
        if (scope != _accountId) allowed = false;
        if (allowed &&
            generation == _closeGeneration &&
            _pendingCapture != null &&
            !skipPending &&
            mounted) {
          final kb = context.kb;
          allowed =
              await showDialog<bool>(
                context: context,
                barrierColor: kb.scrim,
                builder: (dialogContext) => ensureKbShadTheme(
                  dialogContext,
                  child: ShadDialog.alert(
                    title: const Text('待收集内容尚未加入'),
                    description: const Text('离开会放弃待收集内容。'),
                    actions: <Widget>[
                      ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: () => Navigator.pop(dialogContext, false),
                        child: const Text('继续收集'),
                      ),
                      ShadButton.destructive(
                        size: ShadButtonSize.sm,
                        onPressed: () => Navigator.pop(dialogContext, true),
                        child: const Text('放弃并离开'),
                      ),
                    ],
                  ),
                ),
              ) ==
              true;
          if (allowed && generation == _closeGeneration) {
            _discardPendingOnLeave = true;
          }
        }
        if (generation != _closeGeneration || scope != _accountId || !mounted) {
          allowed = false;
        }
        if (allowed && _closeWantsLock) {
          setState(() => _closeLocked = true);
        } else {
          await documents.currentState?.resumeEditing();
        }
      } catch (_) {
        allowed = false;
        await documents.currentState?.resumeEditing();
      } finally {
        if (mounted) setState(() => _closeChecking = false);
        _closeFuture = null;
        completer.complete(allowed);
      }
    }();
    return completer.future;
  }

  Future<bool> _canLeave({
    bool keepLocked = false,
    bool allowCreating = false,
  }) async {
    if (creating && !allowCreating) return false;
    if (location.mode == ToolMode.editor) {
      return await documents.currentState?.canLeave(keepLocked: keepLocked) ??
          true;
    }
    return await captures.currentState?.canLeave() ?? true;
  }

  Future<void> resumeInteraction() async {
    _closeGeneration++;
    _discardPendingOnLeave = false;
    if (mounted) setState(() => _closeLocked = false);
    await documents.currentState?.resumeEditing();
  }

  Future<bool> navigate(ToolLocation next) async {
    final sameDocument =
        location.mode == ToolMode.editor &&
        next.mode == ToolMode.editor &&
        location.documentId == next.documentId;
    if (!sameDocument && !await canLeave(keepLocked: true)) return false;
    if (!mounted) return false;
    _setLocation(next);
    return true;
  }

  void _setLocation(ToolLocation next) {
    _debounce?.cancel();
    _request?.cancel();
    _generation++;
    setState(() {
      location = next;
      _captureOpened = false;
      _closeLocked = false;
      if (_discardPendingOnLeave && !_applyingPending) {
        _pendingCapture = null;
        _pendingCaptureOwner = null;
      }
      _discardPendingOnLeave = false;
    });
    if (query.text != next.query) {
      _lastQueued = next.query.trim();
      query.text = next.query;
    }
    if (next.mode == ToolMode.search) _loadSearch();
    if (next.mode == ToolMode.capture) _openCaptureAfterFrame();
    widget.onLocationChanged?.call(next);
  }

  void _openAccepted(String id, {String? blockId}) => _setLocation(
    ToolLocation(
      mode: ToolMode.editor,
      query: query.text,
      documentId: id,
      blockId: blockId,
    ),
  );

  void _inputChanged() {
    if (location.mode != ToolMode.search) return;
    final composing = query.value.composing;
    if (composing.isValid && !composing.isCollapsed) {
      _wasComposing = true;
      _debounce?.cancel();
      _request?.cancel();
      _generation++;
      return;
    }
    final value = query.text.trim();
    if (value == _lastQueued && !_wasComposing) return;
    _wasComposing = false;
    _lastQueued = value;
    _debounce?.cancel();
    _request?.cancel();
    _generation++;
    _debounce = Timer(const Duration(milliseconds: 180), () {
      if (!mounted || location.mode != ToolMode.search) return;
      location = ToolLocation(mode: ToolMode.search, query: value);
      widget.onLocationChanged?.call(location);
      _loadSearch();
    });
  }

  Future<List<Map<String, dynamic>>> _fetchSearch(
    String text, {
    CancelToken? cancel,
  }) async {
    final response = text.isEmpty
        ? await widget.api.get('/api/v1/document-tree', cancelToken: cancel)
        : await widget.api.get(
            '/api/v1/search',
            query: {'q': text, 'scope': 'documents'},
            cancelToken: cancel,
          );
    final items = text.isEmpty
        ? response as List
        : (response as Map)['items'] as List;
    return items
        .whereType<Map>()
        .where((item) => text.isEmpty || item['type'] == 'document')
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
  }

  Future<void> _loadSearch() async {
    final owner = _accountId;
    final generation = ++_generation;
    _request?.cancel();
    if (widget.authenticatedScope != null && owner == null) {
      setState(() {
        results = [];
        _resultsOwner = null;
        loading = false;
        error = null;
      });
      return;
    }
    final cancel = CancelToken();
    _request = cancel;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final text = query.text.trim();
      final items = await _fetchSearch(text, cancel: cancel);
      if (!mounted || generation != _generation) return;
      if (widget.authenticatedScope != null && owner != _accountId) {
        setState(() {
          results = [];
          _resultsOwner = null;
        });
        return;
      }
      setState(() {
        results = items;
        _resultsOwner = owner;
      });
    } catch (_) {
      if (mounted && generation == _generation) {
        setState(() {
          if (widget.authenticatedScope != null && owner != _accountId) {
            results = [];
            _resultsOwner = null;
          } else {
            error = '无法读取文章，请重试。';
          }
        });
      }
    } finally {
      if (mounted && generation == _generation) setState(() => loading = false);
    }
  }

  Future<void> _createDocument() async {
    if (creating) return;
    setState(() {
      creating = true;
      error = null;
    });
    try {
      if (!await _prepareClose(lock: false, allowCreating: true)) return;
      if (!mounted) return;
      final alreadyCreated = _createdDocumentId;
      if (alreadyCreated != null) {
        _createdDocumentId = null;
        _setLocation(
          ToolLocation(
            mode: ToolMode.editor,
            query: query.text,
            documentId: alreadyCreated,
          ),
        );
        return;
      }
      var id = _createdDocumentId;
      if (id == null) {
        final operation = _createOperation ??= const Uuid().v4();
        final result = await widget.api.post(
          '/api/v1/documents',
          data: {
            'operationId': operation,
            'title': '',
            'content': createEmptyDocumentContent(blockId: operation),
          },
        ) as Map;
        if (!mounted) return;
        id = result['id'] as String;
        _createdDocumentId = id;
        _createOperation = null;
      }
      // The capture can change while the request is in flight. Never navigate
      // until the currently visible contents have passed the departure guard.
      if (!await _prepareClose(lock: true, allowCreating: true)) {
        if (mounted) setState(() => error = '文章已创建，处理收集内容后可打开。');
        return;
      }
      if (!mounted) return;
      _createdDocumentId = null;
      _setLocation(
        ToolLocation(mode: ToolMode.editor, query: query.text, documentId: id),
      );
    } catch (_) {
      if (mounted) {
        setState(
          () => error = _createdDocumentId == null
              ? '创建结果尚未确认，请重试。'
              : '文章已创建，请重试打开。',
        );
      }
    } finally {
      if (mounted) setState(() => creating = false);
    }
  }

  Widget _navButton(
    BuildContext context, {
    required IconData icon,
    required String label,
    required bool active,
    required VoidCallback? onPressed,
  }) {
    final kb = context.kb;
    return ShadButton.ghost(
      size: ShadButtonSize.sm,
      enabled: onPressed != null,
      onPressed: onPressed,
      decoration: ShadDecoration(
        border: ShadBorder.all(radius: kb.borderRadiusFull, width: 0),
      ),
      backgroundColor: active ? kb.well : Colors.transparent,
      hoverBackgroundColor: active ? kb.well : kb.hover,
      foregroundColor: kb.ink,
      hoverForegroundColor: kb.ink,
      leading: Icon(icon, size: 14, color: active ? kb.amber : kb.ink2),
      child: Text(
        label,
        style: kb.uiTextStyle(
          fontSize: 13,
          fontWeight: active ? FontWeight.w600 : FontWeight.w500,
          color: kb.ink,
        ),
      ),
    );
  }

  Widget _buildTopbar(BuildContext context, ToolMode mode) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final leadingItems = <Widget>[
      _navButton(
        context,
        icon: mode == ToolMode.editor
            ? LucideIcons.arrowLeft
            : LucideIcons.fileText,
        label: mode == ToolMode.editor ? '返回搜索' : '文章',
        active: mode == ToolMode.search,
        onPressed: () =>
            navigate(ToolLocation(mode: ToolMode.search, query: query.text)),
      ),
      if (mode != ToolMode.editor) ...<Widget>[
        const SizedBox(width: 4),
        _navButton(
          context,
          icon: LucideIcons.inbox,
          label: '收集箱',
          active: mode == ToolMode.inbox || mode == ToolMode.capture,
          onPressed: () => navigate(const ToolLocation(mode: ToolMode.inbox)),
        ),
        const SizedBox(width: 4),
        ShadButton.ghost(
          size: ShadButtonSize.sm,
          decoration: ShadDecoration(
            border: ShadBorder.all(radius: kb.borderRadiusFull, width: 0),
          ),
          onPressed: () {
            if (mode == ToolMode.inbox) {
              captures.currentState?.openQuickCapture();
            } else {
              navigate(const ToolLocation(mode: ToolMode.capture));
            }
          },
          leading: Icon(LucideIcons.sparkles, size: 14, color: kb.ink2),
          child: const Text('快速收集'),
        ),
        const SizedBox(width: 6),
        ShadButton(
          size: ShadButtonSize.sm,
          enabled: !creating,
          onPressed: creating ? null : _createDocument,
          leading: creating
              ? const KbSpinner(label: '正在创建文章')
              : const Icon(LucideIcons.plus, size: 13.5),
          child: Text(_createdDocumentId != null ? '打开已创建文章' : '新建文章'),
        ),
      ],
    ];
    final trailingAction =
        mode == ToolMode.editor &&
            location.documentId != null &&
            widget.onOpenDocumentWindow != null
        ? ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => widget.onOpenDocumentWindow!(
              location.documentId!,
              location.blockId,
            ),
            leading: const Icon(LucideIcons.externalLink, size: 13),
            child: const Text('新窗口打开'),
          )
        : null;
    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight + 4,
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: compact
            ? SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: <Widget>[
                    ...leadingItems,
                    if (trailingAction != null) ...<Widget>[
                      const SizedBox(width: 8),
                      trailingAction,
                    ],
                  ],
                ),
              )
            : Row(
                children: <Widget>[
                  ...leadingItems,
                  const Spacer(),
                  ?trailingAction,
                ],
              ),
      ),
    );
  }

  Widget _buildPendingCaptureBanner(BuildContext context) {
    return KbBanner(
      message: '有待收集内容，加入草稿前不会覆盖现有输入。',
      tone: KbStatusTone.warning,
      icon: LucideIcons.inbox,
      trailing: ShadButton(
        size: ShadButtonSize.sm,
        onPressed: _applyPendingCapture,
        child: const Text('加入收集'),
      ),
    );
  }

  Widget _buildErrorBanner(BuildContext context, {bool showRetry = false}) {
    final kb = context.kb;
    return KbBanner(
      message: error!,
      tone: KbStatusTone.danger,
      rounded: true,
      bordered: true,
      borderRadius: kb.borderRadiusPanel,
      margin: const EdgeInsets.fromLTRB(16, 10, 16, 0),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      trailing: showRetry
          ? ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _loadSearch,
              child: const Text('重试'),
            )
          : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final mode = location.mode;

    return ensureKbShadTheme(
      context,
      child: AbsorbPointer(
        key: const ValueKey('tool-interaction-lock'),
        absorbing: _closeChecking || _closeLocked,
        child: ExcludeFocus(
          excluding: _closeChecking || _closeLocked,
          child: KbAtmosphereBackdrop(
            variant: KbAtmosphereVariant.quiet,
            child: Material(
              color: Colors.transparent,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  _buildTopbar(context, mode),
                  if (_pendingCapture != null &&
                      _pendingCaptureOwner == _accountId)
                    _buildPendingCaptureBanner(context),
                  if (error != null)
                    _buildErrorBanner(
                      context,
                      showRetry: mode == ToolMode.search,
                    ),
                  Expanded(
                    child: switch (mode) {
                      ToolMode.search => _searchView(context),
                      ToolMode.editor =>
                        location.documentId == null
                            ? const KbEmptyState(
                                icon: LucideIcons.fileText,
                                title: '请选择文章',
                              )
                            : DocumentsScreen(
                                key: documents,
                                api: widget.api,
                                documentId: location.documentId,
                                initialBlockId: location.blockId,
                                onOpenDocument: _openAccepted,
                                onOpenDocumentBlock: (id, block) =>
                                    _openAccepted(id, blockId: block),
                                onOpenAgent: widget.onOpenDocumentAgent,
                                authenticatedScope: widget.authenticatedScope,
                              ),
                      ToolMode.inbox || ToolMode.capture => CapturesScreen(
                        key: captures,
                        api: widget.api,
                        onOpenDocument: (id) => navigate(
                          ToolLocation(
                            mode: ToolMode.editor,
                            documentId: id,
                            query: query.text,
                          ),
                        ),
                        onOpenAgent: widget.onOpenCaptureAgent,
                      ),
                    },
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _searchView(BuildContext context) {
    final kb = context.kb;
    final visibleResults =
        widget.authenticatedScope != null && _resultsOwner != _accountId
        ? <Map<String, dynamic>>[]
        : results;

    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              ShadInput(
                key: const ValueKey('tool-search-input'),
                controller: query,
                decoration: ShadDecoration(
                  color: kb.glass,
                  shadows: kb.shadowGlass,
                  border: ShadBorder.all(
                    radius: kb.borderRadiusFull,
                    color: kb.rimFlat,
                    width: 0.5,
                  ),
                  focusedBorder: ShadBorder.all(
                    radius: kb.borderRadiusFull,
                    color: kb.amber,
                    width: 1,
                  ),
                ),
                leading: Icon(LucideIcons.search, size: 15, color: kb.ink3),
                placeholder: const Text('搜索文章'),
                trailing: query.text.isEmpty
                    ? null
                    : Tooltip(
                        message: '清空搜索',
                        child: ShadButton.ghost(
                          height: 22,
                          width: 22,
                          padding: EdgeInsets.zero,
                          onPressed: () {
                            query.clear();
                            setState(() {});
                          },
                          child: Icon(LucideIcons.x, size: 13, color: kb.ink2),
                        ),
                      ),
              ),
              const SizedBox(height: 16),
              Expanded(
                child: loading && visibleResults.isEmpty
                    ? SingleChildScrollView(
                        child: KbSkeleton(
                          enabled: true,
                          child: SettingsGroup(
                            children: <Widget>[
                              for (var i = 0; i < 4; i++)
                                const SettingsRow(
                                  title: '正在加载知识库文章标题',
                                  description: '正在读取文章摘要内容…',
                                ),
                            ],
                          ),
                        ),
                      )
                    : visibleResults.isEmpty
                    ? Align(
                        alignment: Alignment.topCenter,
                        child: KbGlassPanel(
                          radius: kb.radiusPanel,
                          child: KbEmptyState(
                            icon: query.text.trim().isEmpty
                                ? LucideIcons.fileText
                                : LucideIcons.search,
                            title: query.text.trim().isEmpty
                                ? '还没有文章，写下第一个想法。'
                                : '未找到匹配文章',
                            description: query.text.trim().isEmpty
                                ? '点击顶部“新建文章”即可开始记录。'
                                : '尝试更换关键词，或新建一篇文章。',
                          ),
                        ),
                      )
                    : SingleChildScrollView(
                        child: SettingsGroup(
                          margin: EdgeInsets.zero,
                          children: <Widget>[
                            for (final item in visibleResults)
                              SettingsRow(
                                leading: Icon(
                                  LucideIcons.fileText,
                                  size: 15,
                                  color: kb.ink2,
                                ),
                                title: '${item['title'] ?? '未命名页面'}',
                                description: item['snippet'] is String
                                    ? item['snippet'] as String
                                    : null,
                                onTap: () {
                                  final id = item['documentId'] ?? item['id'];
                                  if (id is String) {
                                    navigate(
                                      ToolLocation(
                                        mode: ToolMode.editor,
                                        query: query.text,
                                        documentId: id,
                                        blockId:
                                            item['sourceBlockId'] as String?,
                                      ),
                                    );
                                  }
                                },
                                trailing: widget.onOpenDocumentWindow == null
                                    ? null
                                    : Tooltip(
                                        message: '新窗口打开',
                                        child: ShadButton.ghost(
                                          height: 28,
                                          width: 28,
                                          padding: EdgeInsets.zero,
                                          onPressed: () {
                                            final id =
                                                item['documentId'] ??
                                                item['id'];
                                            if (id is String) {
                                              widget.onOpenDocumentWindow!(
                                                id,
                                                item['sourceBlockId']
                                                    as String?,
                                              );
                                            }
                                          },
                                          child: Icon(
                                            LucideIcons.externalLink,
                                            size: 14,
                                            color: kb.ink2,
                                          ),
                                        ),
                                      ),
                              ),
                          ],
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
