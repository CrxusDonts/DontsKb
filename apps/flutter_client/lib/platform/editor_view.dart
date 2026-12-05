import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart' show CancelToken;
// Shares Flutter Material types with the workspace.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_selector/file_selector.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import '../data/api_client.dart';
import '../data/asset_service.dart';
import '../data/session.dart';
import '../features/agent/agent_excerpt.dart';
import '../features/documents/document_reference.dart';
import '../ui/core/ui_core.dart'
    show
        KbMotion,
        KbSkeleton,
        KbStatusTone,
        KbTokensBuildContext,
        showKbDialog,
        showKbToast;
import 'drawio_dialog.dart';
import 'editor_asset_transfers.dart';
import 'editor_attachment_actions.dart';
import 'editor_messages.g.dart';
import 'html_editor_dialog.dart';
import 'platform_view_helper.dart';

class EditorAppearance extends InheritedWidget {
  const EditorAppearance({
    super.key,
    required this.serif,
    required this.wide,
    required super.child,
  });
  final bool serif;
  final bool wide;

  static EditorAppearance? of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<EditorAppearance>();

  @override
  bool updateShouldNotify(EditorAppearance oldWidget) =>
      serif != oldWidget.serif || wide != oldWidget.wide;
}

class EditorSnapshot {
  const EditorSnapshot({required this.content, this.title, this.dirty});

  final Map<String, dynamic> content;
  final String? title;
  final bool? dirty;
}

class EditorController {
  Future<EditorSnapshot?> Function({required bool freeze})? _snapshot;
  Future<void> Function()? _resume;
  Future<void> Function(Map<String, Object?>)? _command;
  Future<bool> Function(EditorFocusTarget)? _focusEditor;
  Future<bool> Function(String)? _setTitle;
  Future<AgentInsertResult> Function(String, AgentInsertMode, AgentExcerpt?)?
  _insertAnswer;
  bool operationInProgress = false;
  bool isOpen = false;
  Future<EditorSnapshot?> requestDocumentSnapshot({
    bool freeze = false,
  }) async => _snapshot?.call(freeze: freeze);
  Future<void> resumeEditing() async => _resume?.call();
  Future<bool> openFindReplace() async =>
      await _focusEditor?.call(EditorFocusTarget.findReplace) ?? false;
  Future<void> focusBlock(String blockId, {bool highlight = false}) async =>
      _command?.call({
        'type': 'focusBlock',
        'blockId': blockId,
        'highlight': highlight,
      });
  Future<bool> focusTitle() async =>
      await _focusEditor?.call(EditorFocusTarget.title) ?? false;
  Future<bool> focusBody() async =>
      await _focusEditor?.call(EditorFocusTarget.body) ?? false;
  Future<bool> setTitle(String title) async =>
      await _setTitle?.call(title) ?? false;
  Future<AgentInsertResult> insertAgentAnswer(
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) async =>
      await _insertAnswer?.call(markdown, mode, excerpt) ??
      AgentInsertResult.unavailable;
}

class EditorView extends StatefulWidget {
  const EditorView({
    super.key,
    required this.documentId,
    required this.content,
    required this.onChanged,
    this.title,
    this.showTitle,
    this.onTitleChanged,
    this.onComposingChanged,
    this.onOpenedBaseline,
    this.onAvailabilityChanged,
    this.onOpenLink,
    this.onSave,
    this.onInternalLink,
    this.onPeekInternalLink,
    this.referencePreviewApi,
    this.onCopyBlockLink,
    this.onAskAgent,
    this.onAskAgentDiagram,
    this.controller,
    this.initialBlockId,
    this.readOnly = false,
  });

  @visibleForTesting
  static EditorPlatformApi? testHostOverride;

  @visibleForTesting
  static Widget Function(
    BuildContext context,
    EditorView widget,
    void Function(int viewId) onPlatformViewCreated,
  )?
  testPlatformViewBuilder;

  @visibleForTesting
  static void dispatchTestMessage(int viewId, Map<String, Object?> message) {
    _EditorViewState._messages.receive(viewId, jsonEncode(message));
  }

  final String documentId;
  final Map<String, dynamic> content;
  final ValueChanged<Map<String, dynamic>> onChanged;
  final String? title;
  final bool? showTitle;
  final ValueChanged<String>? onTitleChanged;
  final ValueChanged<bool>? onComposingChanged;
  final ValueChanged<EditorSnapshot>? onOpenedBaseline;
  final ValueChanged<bool>? onAvailabilityChanged;
  final ValueChanged<Uri>? onOpenLink;
  final VoidCallback? onSave;
  final void Function(String documentId, String? blockId)? onInternalLink;
  final void Function(String documentId, String? blockId)? onPeekInternalLink;
  final ApiClient? referencePreviewApi;
  final ValueChanged<String>? onCopyBlockLink;
  final ValueChanged<AgentExcerpt>? onAskAgent;
  final ValueChanged<String>? onAskAgentDiagram;
  final EditorController? controller;
  final String? initialBlockId;
  final bool readOnly;

  @override
  State<EditorView> createState() => _EditorViewState();
}

class _EditorMessages extends EditorFlutterApi {
  final clients = <int, void Function(String)>{};

  @override
  void receive(int viewId, String json) => clients[viewId]?.call(json);
}

@visibleForTesting
Map<String, Object?> editorClipboardScope(SessionController? session) {
  final account = session?.account;
  if (session == null || account == null || session.reauthenticationRequired) {
    return {};
  }
  return {'workspaceId': account.id, 'origin': session.api.origin};
}

@visibleForTesting
Future<List<Map<String, String>>> findEditorLinkDocuments(
  ApiClient api,
  String query,
) async {
  final term = query.trim();
  final result = term.isEmpty
      ? await api.get('/api/v1/documents', query: {'limit': 12})
      : await api.get(
          '/api/v1/search',
          query: {'q': term, 'scope': 'documents', 'limit': 12},
        );
  final rows = term.isEmpty
      ? (result is List ? result : const <Object?>[])
      : (result is Map && result['items'] is List
            ? result['items'] as List
            : const <Object?>[]);
  return [
    for (final item in rows.whereType<Map>().take(12))
      if ((term.isEmpty ? item['id'] : item['documentId']) case final String id
          when id.isNotEmpty && (term.isEmpty || item['type'] == 'document'))
        {
          'documentId': id,
          'label':
              item['title'] is String && (item['title'] as String).isNotEmpty
              ? item['title'] as String
              : '无标题',
        },
  ];
}

class _EditorViewState extends State<EditorView> {
  static final _messages = _EditorMessages();
  static final _host = EditorPlatformApi();
  EditorPlatformApi get _api => EditorView.testHostOverride ?? _host;
  final _requests = <int, Completer<EditorSnapshot?>>{};
  final _answerRequests = <int, Completer<AgentInsertResult>>{};
  ({int id, CancelToken token})? _referenceRead;
  Object? _referenceOwner;
  ({String origin, String? accountId})? _inlineHtmlOwner;
  bool _inlineHtmlEnabled = false;
  final _inlineHtmlReads = <int, CancelToken>{};
  ({int id, Completer<bool> completion})? _diagramAcknowledgement;
  ({int id, Completer<String?> completion})? _htmlAcknowledgement;
  late final Future<EditorSnapshot?> Function({required bool freeze})
  _snapshot = _requestSnapshot;
  late final Future<void> Function() _resume = _resumeEditing;
  late final Future<void> Function(Map<String, Object?>) _command =
      _sendCommand;
  late final _focus = _requestEditorFocus;
  late final _setTitleCallback = _setTitle;
  late final _insertAnswer = _insertAgentAnswer;
  int? _viewId;
  int _requestId = 0;
  int _sequence = 0;
  String _session = const Uuid().v4();
  bool _ready = false;
  bool _opening = false;
  bool _opened = false;
  String? _linkedBlock;
  String _lastKnownTitle = '';
  bool _composing = false;
  bool _modalInFlight = false;
  late final _transfers = EditorAssetTransfers(
    assets: () => mounted ? context.read<AssetService?>() : null,
    currentScope: _transferScope,
    canStart: () =>
        _opened &&
        !widget.readOnly &&
        !_frozen &&
        !_composing &&
        !_modalInFlight,
    pickFile: (kind) => openFile(
      acceptedTypeGroups: kind == EditorFileKind.image
          ? const [
              XTypeGroup(
                label: '图片',
                extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'],
              ),
            ]
          : const [],
    ),
    send: (message) => _send(message, reportFailure: false),
    notice: _assetNotice,
    onChanged: _syncOperationState,
  );
  bool _frozen = false;
  String? _error;

  bool get _hasPendingOperation => _modalInFlight || _transfers.pending;

  bool get _effectiveShowTitle =>
      widget.showTitle ??
      (!widget.readOnly &&
          (widget.title != null || widget.onTitleChanged != null));

  Object? _transferScope() {
    if (!mounted) return null;
    final authentication = context.read<SessionController?>();
    final owner = authentication?.account;
    if (authentication != null &&
        (owner == null || authentication.reauthenticationRequired)) {
      return null;
    }
    return (session: _session, owner: owner);
  }

  void _syncOperationState() {
    if (widget.controller?._snapshot == _snapshot) {
      widget.controller?.operationInProgress = _hasPendingOperation;
    }
  }

  void _attachController() {
    final controller = widget.controller;
    if (controller == null) return;
    controller._snapshot = _snapshot;
    controller._resume = _resume;
    controller._command = _command;
    controller._focusEditor = _focus;
    controller._setTitle = _setTitleCallback;
    controller._insertAnswer = _insertAnswer;
    controller.isOpen = _opened;
    _syncOperationState();
  }

  @override
  void initState() {
    super.initState();
    if (supportsEmbeddedWebViews) EditorFlutterApi.setUp(_messages);
    _attachController();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    EditorAppearance.of(context);
    context.watch<SessionController?>();
    _transfers.cancelStale();
    final owner = _transferScope();
    if (owner != _referenceOwner) {
      _referenceOwner = owner;
      _cancelReferenceRead();
      final enabled = _canReadInlineHtml;
      if ((_opened || _opening) && _inlineHtmlEnabled != enabled) {
        _inlineHtmlEnabled = enabled;
        if (!enabled) _cancelInlineHtmlReads();
        unawaited(
          _send({
            'type': enabled ? 'resumeInlineHtml' : 'invalidateInlineHtml',
          }, reportFailure: false),
        );
      }
      if (_opened && widget.referencePreviewApi != null) {
        unawaited(
          _send({'type': 'closeDocumentPreview'}, reportFailure: false),
        );
      }
    }
    if (_ready) {
      _sendAppearance();
      if (_opened) {
        unawaited(
          _send({
            'type': 'clipboardScope',
            ..._clipboardScope(),
          }, reportFailure: false),
        );
      }
    }
  }

  @override
  void didUpdateWidget(EditorView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.controller, widget.controller)) {
      if (oldWidget.controller?._snapshot == _snapshot) {
        oldWidget.controller?._snapshot = null;
        oldWidget.controller?._resume = null;
        oldWidget.controller?._command = null;
        oldWidget.controller?._focusEditor = null;
        oldWidget.controller?._setTitle = null;
        oldWidget.controller?._insertAnswer = null;
        oldWidget.controller?.isOpen = false;
        oldWidget.controller?.operationInProgress = false;
      }
      _attachController();
    }
    if (oldWidget.documentId != widget.documentId ||
        oldWidget.readOnly != widget.readOnly ||
        oldWidget.showTitle != widget.showTitle) {
      _modalInFlight = false;
      _transfers.clear();
      _cancelReferenceRead();
      _cancelInlineHtmlReads();
      _session = const Uuid().v4();
      _referenceOwner = _transferScope();
      _sequence = 0;
      _opened = _opening = _composing = false;
      _linkedBlock = null;
      _lastKnownTitle = widget.title ?? '';
      _frozen = false;
      widget.controller?.isOpen = false;
      _error = null;
      _cancelRequests();
      if (_ready) _open();
    } else {
      if (widget.initialBlockId != oldWidget.initialBlockId && _opened) {
        if (widget.initialBlockId case final id?) {
          unawaited(
            _sendCommand({
              'type': 'focusBlock',
              'blockId': id,
              'highlight': true,
            }),
          );
        } else {
          _linkedBlock = null;
        }
      }
      if (_opened &&
          _effectiveShowTitle &&
          widget.title != null &&
          widget.title != _lastKnownTitle) {
        unawaited(_setTitle(widget.title!));
      }
    }
  }

  void _onPlatformViewCreated(int id) {
    _viewId = id;
    _messages.clients[id] = _onMessage;
    unawaited(_send({'type': 'probe'}, reportFailure: false));
  }

  Future<void> _send(
    Map<String, Object?> fields, {
    bool reportFailure = true,
  }) async {
    final id = _viewId;
    if (id == null) return;
    try {
      await _api.send(
        id,
        jsonEncode({'version': 1, 'session': _session, ...fields}),
      );
    } on Exception {
      if (reportFailure && mounted) setState(() => _error = '无法与正文编辑器通信。');
    }
  }

  Future<void> _sendCommand(Map<String, Object?> message) async {
    if (!_opened) return;
    if (message['type'] == 'focusBlock' && message['highlight'] == true) {
      _linkedBlock = message['blockId'] as String;
    }
    await _send(message, reportFailure: false);
  }

  Future<bool> _requestEditorFocus(EditorFocusTarget target) async {
    final id = _viewId;
    if (id == null ||
        !_opened ||
        widget.readOnly ||
        _frozen ||
        _composing ||
        _hasPendingOperation ||
        (target == EditorFocusTarget.title && !_effectiveShowTitle)) {
      return false;
    }
    final session = _session;
    try {
      final accepted = await _api
          .focusEditor(id, session, target)
          .timeout(const Duration(seconds: 2));
      return accepted && mounted && session == _session && !_frozen;
    } on Exception {
      return false;
    }
  }

  Future<bool> _setTitle(String nextTitle) async {
    final id = _viewId;
    if (id == null || !_opened || !_effectiveShowTitle || _composing) {
      return false;
    }
    final session = _session;
    try {
      final accepted = await _api
          .setTitle(id, session, nextTitle)
          .timeout(const Duration(seconds: 2));
      if (accepted && mounted && session == _session) {
        _lastKnownTitle = nextTitle;
        return true;
      }
      return false;
    } on Exception {
      return false;
    }
  }

  Map<String, Object?> _clipboardScope() =>
      editorClipboardScope(context.read<SessionController?>());

  void _open() {
    if (_opening || _opened) return;
    _opening = true;
    _inlineHtmlOwner = _currentHtmlOwner();
    _inlineHtmlEnabled = _canReadInlineHtml;
    final initialTitle = widget.title ?? '';
    _lastKnownTitle = initialTitle;
    unawaited(
      _send({
        'type': 'open',
        'content': widget.content,
        if (widget.title != null) 'title': initialTitle,
        'showTitle': _effectiveShowTitle,
        'readOnly': widget.readOnly,
        'agentEnabled': widget.onAskAgent != null,
        'inlineHtmlEnabled': _inlineHtmlEnabled,
        'blockLinksEnabled': widget.onCopyBlockLink != null,
        'documentLinksEnabled': widget.onInternalLink != null,
        'referencePreviewEnabled':
            !widget.readOnly &&
            widget.referencePreviewApi != null &&
            widget.onPeekInternalLink != null,
        ..._clipboardScope(),
      }),
    );
  }

  void _sendAppearance() {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final design = EditorAppearance.of(context);
    unawaited(
      _send({
        'type': 'appearance',
        'theme': dark ? 'dark' : 'light',
        'serif': design?.serif ?? false,
        'wide': design?.wide ?? false,
      }),
    );
  }

  void _onMessage(String json) {
    if (!mounted) return;
    final Object? decoded;
    try {
      decoded = jsonDecode(json);
    } on FormatException {
      return;
    }
    if (decoded is! Map<String, dynamic> || decoded['version'] != 1) return;
    if (decoded['type'] == 'ready') {
      _ready = true;
      _sendAppearance();
      _open();
      return;
    }
    if (decoded['session'] != _session) return;
    switch (decoded['type']) {
      case 'opened':
        setState(() {
          _opened = true;
          _opening = false;
        });
        widget.controller?.isOpen = true;
        final openedContent = decoded['content'];
        final rawOpenedTitle = decoded['title'];
        if (openedContent is Map<String, dynamic>) {
          widget.onOpenedBaseline?.call(
            EditorSnapshot(
              content: openedContent,
              title: _effectiveShowTitle && rawOpenedTitle is String
                  ? rawOpenedTitle
                  : null,
              dirty: false,
            ),
          );
        }
        widget.onAvailabilityChanged?.call(true);
        if (widget.initialBlockId case final id?) {
          unawaited(
            _sendCommand({
              'type': 'focusBlock',
              'blockId': id,
              'highlight': true,
            }),
          );
        }
      case 'error':
        _opening = false;
        widget.onAvailabilityChanged?.call(false);
        setState(() => _error = '无法加载这篇文章的正文。');
      case 'composing':
        final active = decoded['active'];
        if (active is bool) {
          _composing = active;
          widget.onComposingChanged?.call(active);
        }
      case 'titleChanged':
        final nextTitle = decoded['title'];
        if (_opened &&
            _effectiveShowTitle &&
            !widget.readOnly &&
            nextTitle is String) {
          _lastKnownTitle = nextTitle;
          widget.onTitleChanged?.call(nextTitle);
        }
      case 'changed':
        final sequence = decoded['sequence'];
        final content = decoded['content'];
        if (sequence is int &&
            sequence > _sequence &&
            content is Map<String, dynamic>) {
          _sequence = sequence;
          widget.onChanged(content);
        }
      case 'snapshot':
        final id = decoded['requestId'];
        final content = decoded['content'];
        final rawTitle = decoded['title'];
        final dirty = decoded['dirty'];
        if (id is int) {
          final snapshotTitle = _effectiveShowTitle && rawTitle is String
              ? rawTitle
              : null;
          if (snapshotTitle != null) {
            _lastKnownTitle = snapshotTitle;
          }
          final snapshot = content is Map<String, dynamic>
              ? EditorSnapshot(
                  content: content,
                  title: snapshotTitle,
                  dirty: dirty is bool ? dirty : null,
                )
              : null;
          _requests.remove(id)?.complete(snapshot);
        }
      case 'save':
        widget.onSave?.call();
      case 'askAgent':
        final text = decoded['text'];
        final prompt = decoded['prompt'];
        final excerptId = decoded['excerptId'];
        if (_opened &&
            !_frozen &&
            !_composing &&
            !widget.readOnly &&
            text is String &&
            text.length <= 18000 &&
            (prompt == null || (prompt is String && prompt.length <= 2000))) {
          final hasText = text.trim().isNotEmpty;
          widget.onAskAgent?.call(
            AgentExcerpt(
              text: text,
              prompt: prompt as String?,
              autoSend:
                  hasText && prompt != null && decoded['autoSend'] == true,
              id: hasText && excerptId is int && excerptId > 0
                  ? excerptId
                  : null,
              editorSession: _session,
            ),
          );
        }
      case 'agentExcerptTooLong':
        showKbToast(
          context,
          '选区过长，请缩小范围再询问 Agent。',
          tone: KbStatusTone.warning,
        );
      case 'askAgentDiagram':
        final id = decoded['blockId'];
        if (_opened &&
            !_frozen &&
            !_composing &&
            !widget.readOnly &&
            id is String &&
            id.isNotEmpty &&
            id.length <= 200) {
          widget.onAskAgentDiagram?.call(id);
        }
      case 'agentAnswerInserted':
        final id = decoded['requestId'];
        final result = decoded['result'];
        if (id is int) {
          _answerRequests.remove(id)?.complete(switch (result) {
            'inserted' => AgentInsertResult.inserted,
            'staleSelection' => AgentInsertResult.staleSelection,
            'invalid' => AgentInsertResult.invalid,
            _ => AgentInsertResult.unavailable,
          });
        }
      case 'requestDocumentPreview':
        unawaited(_loadReferencePreview(decoded));
      case 'cancelDocumentPreview':
        if (decoded['requestId'] case final int id) _cancelReferenceRead(id);
      case 'openInternalLink':
      case 'peekInternalLink':
        final target = decoded['documentId'];
        final block = decoded['blockId'];
        final open = decoded['type'] == 'peekInternalLink'
            ? (widget.readOnly ? null : widget.onPeekInternalLink)
            : widget.onInternalLink;
        if (_opened &&
            !_frozen &&
            !_composing &&
            target is String &&
            _uuid.hasMatch(target)) {
          open?.call(
            target,
            block is String && block.trim().isNotEmpty ? block : null,
          );
        }
      case 'copyBlockLink':
        final block = decoded['blockId'];
        if (_opened &&
            !_frozen &&
            !_composing &&
            !widget.readOnly &&
            block is String &&
            block.trim().isNotEmpty) {
          widget.onCopyBlockLink?.call(block);
        }
      case 'blockTargetMissing':
        final block = decoded['blockId'];
        if (_opened && block is String && block == _linkedBlock) {
          showKbToast(context, '目标块已不存在', tone: KbStatusTone.warning);
        }
      case 'searchDocuments':
        unawaited(_findDocuments(decoded));
      case 'cancelInlineHtmlRead':
        _inlineHtmlReads.remove(decoded['requestId'])?.cancel();
      case 'readInlineHtml':
        unawaited(_readInlineHtml(decoded));
      case 'assetRead':
        unawaited(_readAsset(decoded));
      case 'previewHtml':
        unawaited(_previewHtml(decoded));
      case 'viewHtmlSource':
        unawaited(_previewHtml(decoded, sourceOnly: true));
      case 'htmlOpen':
        unawaited(_authorHtml(decoded));
      case 'htmlApplied':
        final pending = _htmlAcknowledgement;
        if (pending != null &&
            decoded['requestId'] == pending.id &&
            !pending.completion.isCompleted) {
          pending.completion.complete(
            decoded['ok'] == true
                ? null
                : decoded['reason'] == 'invalid'
                ? 'invalid'
                : 'stale',
          );
        }
      case 'htmlError':
        final message = decoded['message'];
        if (message is String && message.length <= 200) {
          showKbToast(context, message, tone: KbStatusTone.danger);
        }
      case 'editDiagram':
        unawaited(_editDiagram(decoded));
      case 'diagramUpdated':
        final pending = _diagramAcknowledgement;
        if (pending != null &&
            decoded['requestId'] == pending.id &&
            !pending.completion.isCompleted) {
          pending.completion.complete(decoded['ok'] == true);
        }
      case 'assetDownload':
        unawaited(_downloadAsset(decoded));
      case 'assetTransferStart':
      case 'assetTransferData':
      case 'assetTransferRetry':
      case 'assetTransferCancel':
      case 'assetTransferInserted':
      case 'assetTransferReadFailed':
        unawaited(_transfers.event(decoded));
      case 'openLink':
        final href = decoded['href'];
        final uri = href is String ? Uri.tryParse(href) : null;
        if (_opened && uri != null && _externalEditorLink(uri)) {
          widget.onOpenLink?.call(uri);
        }
    }
  }

  static bool _externalEditorLink(Uri uri) => switch (uri.scheme) {
    'http' || 'https' => uri.host.isNotEmpty && uri.userInfo.isEmpty,
    'mailto' => !uri.hasAuthority && uri.path.contains('@'),
    _ => false,
  };

  static final _uuid = RegExp(r'^[a-fA-F0-9-]{36}$');

  Future<void> _findDocuments(Map<String, dynamic> request) async {
    final requestId = request['requestId'];
    final query = request['query'];
    final api = context.read<ApiClient?>();
    if (api == null || requestId is! int || query is! String) return;
    final session = _session;
    var items = <Map<String, String>>[];
    try {
      items = await findEditorLinkDocuments(api, query);
    } on Exception {
      // Keep the link picker open so a changed query can retry.
    }
    if (mounted && session == _session) {
      await _send({
        'type': 'documentResults',
        'requestId': requestId,
        'items': items,
      }, reportFailure: false);
    }
  }

  Future<void> _readAsset(Map<String, dynamic> request) async {
    final id = request['assetId'];
    final requestId = request['requestId'];
    final assets = context.read<AssetService?>();
    if (assets == null ||
        id is! String ||
        !_uuid.hasMatch(id) ||
        requestId is! int) {
      return;
    }
    final session = _session;
    try {
      final bytes = await assets.read(id);
      if (mounted && session == _session) {
        await _send({
          'type': 'asset',
          'requestId': requestId,
          'bytes': base64Encode(bytes),
        });
      }
    } on Exception {
      if (mounted && session == _session) {
        await _send({
          'type': 'asset',
          'requestId': requestId,
        }, reportFailure: false);
      }
    }
  }

  ({String origin, String? accountId})? _currentHtmlOwner() {
    final authentication = context.read<SessionController?>();
    if (authentication != null) {
      final account = authentication.account;
      if (account == null) return null;
      return (origin: authentication.api.origin, accountId: account.id);
    }
    final assets = context.read<AssetService?>();
    return assets == null ? null : (origin: assets.api.origin, accountId: null);
  }

  bool get _canReadInlineHtml =>
      _inlineHtmlOwner != null &&
      _inlineHtmlOwner == _currentHtmlOwner() &&
      _transferScope() != null;

  void _cancelInlineHtmlReads() {
    for (final read in _inlineHtmlReads.values) {
      read.cancel();
    }
    _inlineHtmlReads.clear();
  }

  Future<void> _readInlineHtml(Map<String, dynamic> request) async {
    final id = request['assetId'];
    final requestId = request['requestId'];
    if (requestId is! int || id is! String || !_uuid.hasMatch(id)) return;
    final assets = context.read<AssetService?>();
    if (!_canReadInlineHtml ||
        assets == null ||
        assets.api.origin != _inlineHtmlOwner?.origin) {
      await _send({
        'type': 'inlineHtml',
        'requestId': requestId,
      }, reportFailure: false);
      return;
    }
    if (_inlineHtmlReads.containsKey(requestId)) return;
    final token = CancelToken();
    _inlineHtmlReads[requestId] = token;
    String? source;
    try {
      source = utf8.decode(
        await assets.readWithLimit(id, 5 * 1024 * 1024, cancelToken: token),
      );
    } on Exception {
      // The block displays a retry control for a failed or invalid attachment.
    }
    if (!identical(_inlineHtmlReads[requestId], token)) return;
    _inlineHtmlReads.remove(requestId);
    if (!mounted ||
        !_canReadInlineHtml ||
        !identical(context.read<AssetService?>(), assets)) {
      return;
    }
    await _send({
      'type': 'inlineHtml',
      'requestId': requestId,
      'source': ?source,
      'origin': assets.api.origin,
    }, reportFailure: false);
  }

  Future<void> _previewHtml(
    Map<String, dynamic> request, {
    bool sourceOnly = false,
  }) async {
    final id = request['assetId'];
    final assets = context.read<AssetService?>();
    if (assets == null || id is! String || !_uuid.hasMatch(id)) return;
    final session = _session;
    await showEditorHtmlPreview(
      context: context,
      assets: assets,
      assetId: id,
      authentication: context.read<SessionController?>(),
      isCurrent: () => session == _session,
      title: request['title'],
      height: request['height'],
      externalResources: request['externalResources'] == true,
      sourceOnly: sourceOnly,
    );
  }

  Future<void> _authorHtml(Map<String, dynamic> message) async {
    final request = message['requestId'];
    if (request is! int || request <= 0) return;
    final assets = context.read<AssetService?>();
    final authentication = context.read<SessionController?>();
    final owner = authentication?.account;
    final start = _session;
    bool current() =>
        mounted &&
        start == _session &&
        (authentication == null ||
            (owner != null &&
                identical(owner, authentication.account) &&
                !authentication.reauthenticationRequired));
    Future<void> cancel() => _send({
      'type': 'htmlCancel',
      'requestId': request,
    }, reportFailure: false);
    final mode = message['mode'];
    final initial = message['initial'];
    if (!current() ||
        assets == null ||
        !_opened ||
        widget.readOnly ||
        _frozen ||
        _hasPendingOperation ||
        _composing ||
        (mode != 'insert' && mode != 'edit') ||
        (mode == 'edit' && initial is! Map<String, dynamic>)) {
      await cancel();
      return;
    }

    final bytes = message['bytes'];
    final filename = message['filename'];
    Uint8List? source;
    if (bytes != null) {
      try {
        const byteLimit = 5 * 1024 * 1024;
        if (bytes is! String ||
            bytes.length > ((byteLimit + 2) ~/ 3) * 4 ||
            filename is! String) {
          throw const FormatException();
        }
        source = base64Decode(bytes);
        if (source.isEmpty || source.length > byteLimit) {
          throw const FormatException();
        }
      } on FormatException {
        await cancel();
        if (mounted) {
          showKbToast(context, '无法读取拖入的 HTML 文件。', tone: KbStatusTone.danger);
        }
        return;
      }
    }

    if (!mounted) return;
    _modalInFlight = true;
    _syncOperationState();
    try {
      await showKbDialog<Map<String, dynamic>>(
        context: context,
        barrierDismissible: false,
        containsPlatformView: true,
        builder: (_) => HtmlEditorDialog(
          assets: assets,
          initialAttributes: initial is Map<String, dynamic> ? initial : null,
          initialSource: source,
          initialFilename: filename is String ? filename : null,
          isCurrent: current,
          onSubmit: (attributes) => _applyHtml(request, attributes, current),
        ),
      );
      if (mounted && start == _session) await cancel();
    } finally {
      if (start == _session) {
        _htmlAcknowledgement = null;
        _modalInFlight = false;
        _syncOperationState();
      }
    }
  }

  Future<void> _applyHtml(
    int request,
    Map<String, dynamic> attributes,
    bool Function() current,
  ) async {
    if (!current()) throw const ApiException(message: '编辑会话已变更，请重新打开这篇文章。');
    final completion = Completer<String?>();
    _htmlAcknowledgement = (id: request, completion: completion);
    await _send({
      'type': 'htmlApply',
      'requestId': request,
      'attributes': attributes,
    }, reportFailure: false);
    final problem = await completion.future.timeout(
      const Duration(seconds: 2),
      onTimeout: () => 'unknown',
    );
    if (problem == 'stale') {
      throw const HtmlCommitRejected('原插入位置或 HTML 块已变更，可以复制当前源码后重新选择位置。');
    }
    if (problem == 'invalid') {
      throw const HtmlCommitRejected('无法应用 HTML 属性，请检查标题、说明或尺寸。');
    }
    if (problem != null) {
      throw const ApiException(message: '编辑器未确认保存，可以重试本次操作。');
    }
  }

  Future<void> _downloadAsset(Map<String, dynamic> request) async {
    final id = request['assetId'];
    final name = request['filename'];
    final assets = context.read<AssetService?>();
    if (assets == null ||
        id is! String ||
        !_uuid.hasMatch(id) ||
        name is! String) {
      return;
    }
    await downloadEditorAttachment(context, assets, id, name);
  }

  void _assetNotice(String message) {
    if (mounted) {
      showKbToast(context, message, tone: KbStatusTone.warning);
    }
  }

  Future<void> _editDiagram(Map<String, dynamic> message) async {
    final request = message['requestId'];
    final block = message['blockId'];
    final source = message['sourceAssetId'];
    if (request is! int || request < 1) return;
    final assets = context.read<AssetService?>();
    if (assets == null ||
        !_opened ||
        widget.readOnly ||
        _frozen ||
        _hasPendingOperation ||
        _composing ||
        block is! String ||
        block.isEmpty ||
        block.length > 200 ||
        (source != null && (source is! String || !_uuid.hasMatch(source)))) {
      await _send({
        'type': 'diagramCancel',
        'requestId': request,
      }, reportFailure: false);
      return;
    }
    final session = _session;
    _modalInFlight = true;
    _syncOperationState();
    try {
      final result = await showKbDialog<DiagramAssets>(
        context: context,
        barrierDismissible: false,
        containsPlatformView: true,
        builder: (_) =>
            DrawioDialog(assets: assets, sourceAssetId: source as String?),
      );
      if (!mounted || session != _session) return;
      if (result == null) {
        await _send({
          'type': 'diagramCancel',
          'requestId': request,
        }, reportFailure: false);
        return;
      }
      final completion = Completer<bool>();
      _diagramAcknowledgement = (id: request, completion: completion);
      await _send({
        'type': 'diagramUpdate',
        'requestId': request,
        'blockId': block,
        'sourceAssetId': result.sourceAssetId,
        'previewAssetId': result.previewAssetId,
      }, reportFailure: false);
      final updated = await completion.future.timeout(
        const Duration(seconds: 2),
        onTimeout: () => false,
      );
      if (mounted && session == _session && !updated) {
        await _send({
          'type': 'diagramCancel',
          'requestId': request,
        }, reportFailure: false);
        if (mounted) {
          showKbToast(
            context,
            '图表写入正文未确认，请检查原图或重新打开图表。',
            tone: KbStatusTone.warning,
          );
        }
      }
    } finally {
      if (session == _session) {
        _diagramAcknowledgement = null;
        _modalInFlight = false;
        _syncOperationState();
      }
    }
  }

  Future<EditorSnapshot?> _requestSnapshot({required bool freeze}) async {
    if (!_opened || _composing || _hasPendingOperation) return null;
    if (freeze) _frozen = true;
    final id = ++_requestId;
    final completer = Completer<EditorSnapshot?>();
    _requests[id] = completer;
    unawaited(
      _send({
        'type': 'snapshot',
        'requestId': id,
        'freeze': freeze,
      }, reportFailure: false),
    );
    try {
      return await completer.future.timeout(
        const Duration(seconds: 2),
        onTimeout: () => null,
      );
    } finally {
      _requests.remove(id);
    }
  }

  Future<void> _resumeEditing() async {
    if (!_frozen) return;
    await _send({'type': 'resume'}, reportFailure: false);
    _frozen = false;
  }

  Future<AgentInsertResult> _insertAgentAnswer(
    String markdown,
    AgentInsertMode mode,
    AgentExcerpt? excerpt,
  ) async {
    if (!_opened ||
        _composing ||
        _frozen ||
        _hasPendingOperation ||
        widget.readOnly) {
      return AgentInsertResult.unavailable;
    }
    if (mode == AgentInsertMode.replace &&
        (excerpt?.editorSession != _session || excerpt?.id == null)) {
      return AgentInsertResult.staleSelection;
    }
    if (markdown.trim().isEmpty || markdown.length > 131072) {
      return AgentInsertResult.invalid;
    }
    final id = ++_requestId;
    final completer = Completer<AgentInsertResult>();
    _answerRequests[id] = completer;
    unawaited(
      _send({
        'type': 'insertAgentAnswer',
        'requestId': id,
        'mode': mode.name,
        'markdown': markdown,
        'excerptId': excerpt?.id,
      }, reportFailure: false),
    );
    try {
      return await completer.future.timeout(
        const Duration(seconds: 2),
        onTimeout: () => AgentInsertResult.unknown,
      );
    } finally {
      _answerRequests.remove(id);
    }
  }

  void _cancelRequests() {
    final html = _htmlAcknowledgement?.completion;
    if (html != null && !html.isCompleted) html.complete('stale');
    _htmlAcknowledgement = null;
    final diagram = _diagramAcknowledgement?.completion;
    if (diagram != null && !diagram.isCompleted) diagram.complete(false);
    _diagramAcknowledgement = null;
    for (final pending in _requests.values) {
      pending.complete(null);
    }
    _requests.clear();
    for (final pending in _answerRequests.values) {
      pending.complete(AgentInsertResult.unavailable);
    }
    _answerRequests.clear();
  }

  @override
  Widget build(BuildContext context) {
    if (_error case final error?) return Center(child: Text(error));
    if (EditorView.testPlatformViewBuilder case final builder?) {
      return builder(context, widget, _onPlatformViewCreated);
    }
    if (!supportsEmbeddedWebViews) {
      return const Center(child: Text('此平台暂不支持正文编辑器。'));
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final kb = context.kb;
    final showSkeleton = !_opened && _error == null;
    final animate = KbMotion.shouldAnimateAmbient(context);
    return Stack(
      fit: StackFit.expand,
      children: [
        ColoredBox(
          color: kb.readingSurfaceSolid,
          child: buildEmbeddedWebView(
            viewType: 'dontskb/editor',
            creationParams: <String, Object>{
              'theme': isDark ? 'dark' : 'light',
            },
            onPlatformViewCreated: _onPlatformViewCreated,
            interactive: true,
          ),
        ),
        Positioned.fill(
          child: IgnorePointer(
            ignoring: !showSkeleton,
            child: AnimatedOpacity(
              opacity: showSkeleton ? 1 : 0,
              duration: animate
                  ? const Duration(milliseconds: 180)
                  : Duration.zero,
              child: ColoredBox(
                color: kb.readingSurfaceSolid,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 22, 20, 16),
                  child: KbSkeleton(
                    enabled: showSkeleton,
                    child: SingleChildScrollView(
                      physics: const NeverScrollableScrollPhysics(),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            height: 20,
                            width: 220,
                            decoration: BoxDecoration(
                              color: kb.hairline,
                              borderRadius: kb.borderRadiusRibbon,
                            ),
                          ),
                          const SizedBox(height: 16),
                          for (final width in const [
                            double.infinity,
                            double.infinity,
                            240.0,
                          ]) ...[
                            Container(
                              height: 12,
                              width: width,
                              decoration: BoxDecoration(
                                color: kb.well,
                                borderRadius: kb.borderRadiusRibbon,
                              ),
                            ),
                            const SizedBox(height: 9),
                          ],
                          const SizedBox(height: 8),
                          Container(
                            height: 120,
                            width: double.infinity,
                            decoration: BoxDecoration(
                              color: kb.well,
                              borderRadius: kb.borderRadiusTile,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }

  void _cancelReferenceRead([int? id]) {
    final pending = _referenceRead;
    if (pending == null || (id != null && pending.id != id)) return;
    _referenceRead = null;
    pending.token.cancel();
  }

  Future<void> _loadReferencePreview(Map<String, dynamic> message) async {
    final api = widget.referencePreviewApi;
    final scope = _transferScope();
    final target = message['documentId'];
    final id = message['requestId'];
    if (api == null ||
        scope == null ||
        widget.readOnly ||
        !_opened ||
        _frozen ||
        _composing ||
        target is! String ||
        !_uuid.hasMatch(target) ||
        id is! int ||
        id <= 0) {
      return;
    }
    _cancelReferenceRead();
    final token = CancelToken();
    final pending = _referenceRead = (id: id, token: token);
    DocumentReferenceSnapshot? document;
    try {
      document = await DocumentReferenceSnapshot.read(api, target, token);
    } catch (_) {
      // An empty response lets the card offer a retry.
    }
    if (!mounted || _referenceRead != pending) return;
    _referenceRead = null;
    if (!_opened ||
        _frozen ||
        _composing ||
        _transferScope() != scope ||
        !identical(widget.referencePreviewApi, api)) {
      return;
    }
    await _send({
      'type': 'documentPreview',
      'requestId': id,
      if (document != null) 'title': document.title,
      if (document != null) 'excerpt': document.excerpt,
    }, reportFailure: false);
  }

  @override
  void dispose() {
    _cancelInlineHtmlReads();
    _transfers.clear();
    _cancelReferenceRead();
    if (widget.controller?._snapshot == _snapshot) {
      widget.controller?._snapshot = null;
      widget.controller?._resume = null;
      widget.controller?._command = null;
      widget.controller?._focusEditor = null;
      widget.controller?._setTitle = null;
      widget.controller?._insertAnswer = null;
      widget.controller?.isOpen = false;
      widget.controller?.operationInProgress = false;
    }
    _messages.clients.remove(_viewId);
    _cancelRequests();
    super.dispose();
  }
}
