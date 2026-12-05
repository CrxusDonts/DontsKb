import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../../app/workspace_theme.dart';
import '../../data/api_client.dart';
import '../../data/session.dart';
import '../../ui/core/ui_core.dart';
import '../captures/captures_screen.dart';
import '../documents/document_content.dart';
import '../documents/documents_screen.dart';
import 'tool_workspace_views.dart';

export 'tool_workspace_views.dart' show ToolLocation, ToolMode;

part 'tool_workspace_close_guard.dart';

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

  void _setWorkspaceState(VoidCallback fn) => setState(fn);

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

  Future<bool> prefillCapture(String text) => _prefillCapture(text);

  Future<bool> canLeave({bool keepLocked = false}) =>
      prepareClose(lock: keepLocked);

  Future<bool> prepareClose({bool lock = false}) => _prepareClose(lock: lock);

  Future<void> resumeInteraction() => _resumeInteraction();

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

  @override
  Widget build(BuildContext context) {
    final mode = location.mode;
    final visibleResults =
        widget.authenticatedScope != null && _resultsOwner != _accountId
        ? <Map<String, dynamic>>[]
        : results;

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
                  ToolWorkspaceTopbar(
                    mode: mode,
                    creating: creating,
                    hasCreatedDocument: _createdDocumentId != null,
                    documentId: location.documentId,
                    blockId: location.blockId,
                    onNavigateSearch: () => navigate(
                      ToolLocation(mode: ToolMode.search, query: query.text),
                    ),
                    onNavigateInbox: () =>
                        navigate(const ToolLocation(mode: ToolMode.inbox)),
                    onQuickCapture: () {
                      if (mode == ToolMode.inbox) {
                        captures.currentState?.openQuickCapture();
                      } else {
                        navigate(const ToolLocation(mode: ToolMode.capture));
                      }
                    },
                    onCreateDocument: _createDocument,
                    onOpenDocumentWindow: widget.onOpenDocumentWindow,
                  ),
                  if (_pendingCapture != null &&
                      _pendingCaptureOwner == _accountId)
                    ToolPendingCaptureBanner(onApply: _applyPendingCapture),
                  if (error != null)
                    ToolErrorBanner(
                      message: error!,
                      showRetry: mode == ToolMode.search,
                      onRetry: _loadSearch,
                    ),
                  Expanded(
                    child: switch (mode) {
                      ToolMode.search => ToolWorkspaceSearchView(
                        queryController: query,
                        loading: loading,
                        results: visibleResults,
                        onClearQuery: () {
                          query.clear();
                          setState(() {});
                        },
                        onOpenDocument: (id, blockId) => navigate(
                          ToolLocation(
                            mode: ToolMode.editor,
                            query: query.text,
                            documentId: id,
                            blockId: blockId,
                          ),
                        ),
                        onOpenDocumentWindow: widget.onOpenDocumentWindow,
                      ),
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
}
