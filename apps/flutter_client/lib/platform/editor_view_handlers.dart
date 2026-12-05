part of 'editor_view.dart';

extension _EditorViewBridgeHandlers on _EditorViewState {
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
        !_editorUuidPattern.hasMatch(id) ||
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
    if (requestId is! int ||
        id is! String ||
        !_editorUuidPattern.hasMatch(id)) {
      return;
    }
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
    if (assets == null || id is! String || !_editorUuidPattern.hasMatch(id)) {
      return;
    }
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
        !_editorUuidPattern.hasMatch(id) ||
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
        (source != null &&
            (source is! String || !_editorUuidPattern.hasMatch(source)))) {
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
        !_editorUuidPattern.hasMatch(target) ||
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
}
