import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart' show CancelToken;
import 'package:file_selector/file_selector.dart';
// Shares Flutter Material types with the workspace.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';

import '../data/api_client.dart';
import '../data/asset_service.dart';
import '../data/session.dart';
import '../features/agent/agent_excerpt.dart';
import '../features/documents/document_reference.dart';
import '../ui/core/ui_core.dart'
    show
        KbStatusTone,
        KbTokensBuildContext,
        kbNonEmptyString,
        showKbDialog,
        showKbToast;
import 'drawio_dialog.dart';
import 'editor_asset_transfers.dart';
import 'editor_attachment_actions.dart';
import 'editor_messages.g.dart';
import 'editor_types.dart';
import 'html_editor_dialog.dart';
import 'platform_view_helper.dart';

export 'editor_types.dart'
    show
        EditorAppearance,
        EditorSnapshot,
        editorClipboardScope,
        findEditorLinkDocuments;

part 'editor_view_handlers.dart';
part 'editor_view_messages.dart';

/// Matches `CURRENT_CONTENT_SCHEMA_VERSION` emitted by `apps/editor-host` in `ready`.
const int kExpectedEditorSchemaVersion = 10;

final _editorUuidPattern = RegExp(r'^[a-fA-F0-9-]{36}$');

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
  int _reloadAttempt = 0;
  String? _error;

  bool get _hasPendingOperation => _modalInFlight || _transfers.pending;

  bool get _effectiveShowTitle =>
      widget.showTitle ??
      (!widget.readOnly &&
          (widget.title != null || widget.onTitleChanged != null));

  void _setViewState(VoidCallback fn) => setState(fn);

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

  void _detachController(EditorController? controller) {
    if (controller?._snapshot != _snapshot) return;
    controller?._snapshot = null;
    controller?._resume = null;
    controller?._command = null;
    controller?._focusEditor = null;
    controller?._setTitle = null;
    controller?._insertAnswer = null;
    controller?.isOpen = false;
    controller?.operationInProgress = false;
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
      _detachController(oldWidget.controller);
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

  Map<String, Object?> _clipboardScope() =>
      editorClipboardScope(context.read<SessionController?>());

  void _reloadEditor() {
    if (_viewId case final id?) {
      _messages.clients.remove(id);
      _viewId = null;
    }
    _modalInFlight = false;
    _transfers.clear();
    _cancelReferenceRead();
    _cancelInlineHtmlReads();
    _cancelRequests();
    _session = const Uuid().v4();
    _referenceOwner = _transferScope();
    _sequence = 0;
    _ready = false;
    _opening = false;
    _opened = false;
    _composing = false;
    _frozen = false;
    _linkedBlock = null;
    _lastKnownTitle = widget.title ?? '';
    widget.controller?.isOpen = false;
    _syncOperationState();
    _setViewState(() {
      _error = null;
      _reloadAttempt++;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_error case final error?) {
      final kb = context.kb;
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                error,
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(fontSize: 14, color: kb.fgMuted),
              ),
              const SizedBox(height: 14),
              OutlinedButton(
                onPressed: _reloadEditor,
                child: const Text('重新加载'),
              ),
            ],
          ),
        ),
      );
    }
    if (EditorView.testPlatformViewBuilder case final builder?) {
      return KeyedSubtree(
        key: ValueKey(_reloadAttempt),
        child: builder(context, widget, _onPlatformViewCreated),
      );
    }
    if (!supportsEmbeddedWebViews) {
      return const Center(child: Text('此平台暂不支持正文编辑器。'));
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final kb = context.kb;
    final showSkeleton = !_opened && _error == null;
    return Stack(
      fit: StackFit.expand,
      children: [
        ColoredBox(
          color: kb.readingSurfaceSolid,
          child: buildEmbeddedWebView(
            key: ValueKey(_reloadAttempt),
            viewType: 'dontskb/editor',
            creationParams: <String, Object>{
              'theme': isDark ? 'dark' : 'light',
            },
            onPlatformViewCreated: _onPlatformViewCreated,
            interactive: true,
          ),
        ),
        EditorLoadingSkeleton(visible: showSkeleton),
      ],
    );
  }

  @override
  void dispose() {
    _cancelInlineHtmlReads();
    _transfers.clear();
    _cancelReferenceRead();
    _detachController(widget.controller);
    _messages.clients.remove(_viewId);
    _cancelRequests();
    super.dispose();
  }
}
