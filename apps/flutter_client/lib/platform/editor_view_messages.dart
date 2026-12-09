part of 'editor_view.dart';

bool _isExternalEditorLink(Uri uri) => switch (uri.scheme) {
  'http' || 'https' => uri.host.isNotEmpty && uri.userInfo.isEmpty,
  'mailto' => !uri.hasAuthority && uri.path.contains('@'),
  _ => false,
};

extension _EditorViewMessageDispatch on _EditorViewState {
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
      if (reportFailure && mounted) {
        _setViewState(() => _error = '无法与正文编辑器通信。');
      }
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

  Future<EditorSnapshot?> _requestSnapshot({required bool freeze}) async {
    if (!_opened || _composing || _hasPendingOperation) return null;
    if (freeze) _frozen = true;
    final id = ++_requestId;
    final completer = Completer<EditorSnapshot?>();
    _requests[id] = completer;
    final session = _session;
    unawaited(
      _send({
        'type': 'snapshot',
        'requestId': id,
        'freeze': freeze,
      }, reportFailure: false),
    );
    EditorSnapshot? snapshot;
    try {
      snapshot = await completer.future.timeout(
        const Duration(seconds: 2),
        onTimeout: () => null,
      );
      return snapshot;
    } finally {
      _requests.remove(id);
      if (freeze && snapshot == null && mounted && session == _session) {
        _frozen = false;
        if (_opened) {
          unawaited(_send({'type': 'resume'}, reportFailure: false));
        }
      }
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

  void _handleEditorError({String? reason}) {
    final wasComposing = _composing;
    _ready = false;
    _opening = false;
    _opened = false;
    _composing = false;
    _frozen = false;
    _modalInFlight = false;
    widget.controller?.isOpen = false;
    _syncOperationState();
    _transfers.clear();
    _cancelReferenceRead();
    _cancelInlineHtmlReads();
    _cancelRequests();
    if (wasComposing) {
      widget.onComposingChanged?.call(false);
    }
    widget.onAvailabilityChanged?.call(false);
    final message = switch (reason) {
      'renderer_crashed' => '正文编辑器进程意外退出，请重新加载。',
      'webview_unsupported' => '当前系统 WebView 版本过低，暂不支持正文编辑器。',
      'schema_mismatch' => '正文编辑器版本不匹配，请重新加载或更新应用。',
      _ => '无法加载这篇文章的正文。',
    };
    _setViewState(() => _error = message);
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
      if (decoded['schema'] != kExpectedEditorSchemaVersion) {
        _handleEditorError(reason: 'schema_mismatch');
        return;
      }
      _ready = true;
      _sendAppearance();
      _open();
      return;
    }
    if (decoded['type'] == 'error') {
      final session = decoded['session'];
      if (session != null && session != _session) return;
      final reason = decoded['reason'];
      _handleEditorError(reason: reason is String ? reason : null);
      return;
    }
    if (decoded['session'] != _session) return;
    switch (decoded['type']) {
      case 'opened':
        _setViewState(() {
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
            _editorUuidPattern.hasMatch(target)) {
          open?.call(target, kbNonEmptyString(block));
        }
      case 'copyBlockLink':
        final block = kbNonEmptyString(decoded['blockId']);
        if (_opened &&
            !_frozen &&
            !_composing &&
            !widget.readOnly &&
            block != null) {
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
        if (_opened && uri != null && _isExternalEditorLink(uri)) {
          widget.onOpenLink?.call(uri);
        }
    }
  }
}
