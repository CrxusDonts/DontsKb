import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import '../app/workspace_theme.dart';
import '../data/asset_service.dart';
import '../ui/core/ui_core.dart';
import 'platform_view_helper.dart';
import 'window_chrome.dart';

typedef DiagramAssets = ({String sourceAssetId, String previewAssetId});

class DrawioDialog extends StatefulWidget {
  const DrawioDialog({super.key, required this.assets, this.sourceAssetId});

  final AssetService assets;
  final String? sourceAssetId;

  @override
  State<DrawioDialog> createState() => _DrawioDialogState();
}

class _DrawioDialogState extends State<DrawioDialog> {
  static final _registry = PlatformViewEventRegistry<String>(
    channel: const MethodChannel('dontskb/drawio-events'),
    decode: (call) {
      final args = call.arguments;
      if (call.method == 'event' && args is Map) {
        final id = args['viewId'];
        final raw = args['json'];
        if (id is int && raw is String) return (viewId: id, event: raw);
      }
      return null;
    },
  );
  static const _sourceLimit = 2 * 1024 * 1024;
  static const _pngPrefix = 'data:image/png;base64,';
  static const _signature = [137, 80, 78, 71, 13, 10, 26, 10];

  int _attempt = 0;
  int? _view;
  bool _loading = true;
  bool _ready = false;
  bool _dirty = false;
  bool _working = false;
  bool _confirming = false;
  Timer? _timeout;
  String? _source;
  String? _error;
  ({
    Uint8List xml,
    Uint8List png,
    String sourceOperation,
    String previewOperation,
  })?
  _pending;
  String? _storedSource;

  @override
  void initState() {
    super.initState();
    _registry.ensureInitialized();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      if (widget.sourceAssetId case final id?) {
        final bytes = await widget.assets.readWithLimit(id, _sourceLimit);
        _source = utf8.decode(bytes);
      }
    } on Exception {
      _error = '无法读取图表源文件，请重试。';
    }
    if (mounted) setState(() => _loading = false);
  }

  void _created(int view) {
    if (_view case final previous?) _registry.detach(previous);
    _view = view;
    _registry.attach(view, _onEvent);
    _timeout?.cancel();
    _timeout = Timer(const Duration(seconds: 35), () {
      if (mounted && !_ready) setState(() => _error = '图表画布未能加载，请重试。');
    });
  }

  void _onEvent(String raw) {
    if (!mounted) return;
    try {
      final json = jsonDecode(raw);
      if (json is! Map) return;
      switch (json['type']) {
        case 'canvasReady':
          _timeout?.cancel();
          setState(() {
            _ready = true;
            _error = null;
          });
        case 'dirty':
          _dirty = true;
        case 'exporting':
          setState(() {
            _dirty = true;
            _working = true;
            _error = null;
          });
        case 'exported':
          _receive(json);
        case 'exit':
          if (json['modified'] == true) _dirty = true;
          unawaited(_close(askWhenClean: false));
        case 'error':
          _timeout?.cancel();
          setState(() {
            _working = false;
            _error = json['message'] is String
                ? json['message'] as String
                : '图表画布发生错误。';
          });
      }
    } on FormatException {
      setState(() {
        _working = false;
        _error = '图表画布返回的数据无效。';
      });
    }
  }

  void _receive(Map<dynamic, dynamic> json) {
    if (!_ready || !_working || _pending != null) return;
    final xml = json['xml'], data = json['png'];
    if (xml is! String ||
        data is! String ||
        !data.startsWith(_pngPrefix) ||
        data.length >
            _pngPrefix.length + ((AssetService.maxUploadBytes + 2) ~/ 3) * 4) {
      throw const FormatException();
    }
    final source = Uint8List.fromList(utf8.encode(xml));
    final png = base64Decode(data.substring(_pngPrefix.length));
    if (source.isEmpty ||
        source.length > _sourceLimit ||
        png.length < _signature.length ||
        png.length > AssetService.maxUploadBytes ||
        List.generate(
          _signature.length,
          (i) => png[i] == _signature[i],
        ).contains(false)) {
      throw const FormatException();
    }
    _pending = (
      xml: source,
      png: png,
      sourceOperation: const Uuid().v4(),
      previewOperation: const Uuid().v4(),
    );
    unawaited(_upload());
  }

  Future<void> _upload() async {
    final pending = _pending;
    if (pending == null) return;
    setState(() {
      _working = true;
      _error = null;
    });
    try {
      final sourceId = _storedSource ??=
          (await widget.assets.upload(
                filename: 'diagram.drawio',
                mimeType: 'text/plain',
                bytes: pending.xml,
                kind: 'attachment',
                operationId: pending.sourceOperation,
              ))['id']
              as String;
      if (!mounted) return;
      final preview = await widget.assets.upload(
        filename: 'diagram.png',
        mimeType: 'image/png',
        bytes: pending.png,
        kind: 'image',
        operationId: pending.previewOperation,
      );
      if (!mounted) return;
      Navigator.pop(context, (
        sourceAssetId: sourceId,
        previewAssetId: preview['id'] as String,
      ));
    } on Exception {
      if (mounted) {
        setState(() {
          _working = false;
          _error = '图表保存失败，可重试保存。';
        });
      }
    }
  }

  Future<void> _close({bool askWhenClean = true}) async {
    if (_working || _confirming) return;
    if (_dirty || (_ready && askWhenClean)) {
      _confirming = true;
      final discard = await showKbDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('图表修改尚未保存'),
          content: const Text('关闭图表编辑器会放弃本次修改。'),
          actions: [
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(context, false),
              child: const Text('继续编辑图表'),
            ),
            ShadButton.destructive(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(context, true),
              child: const Text('仍然离开'),
            ),
          ],
        ),
      );
      _confirming = false;
      if (!mounted || discard != true) return;
    }
    if (mounted) Navigator.pop(context);
  }

  void _retry() {
    if (_pending != null) {
      unawaited(_upload());
      return;
    }
    if (widget.sourceAssetId != null && _source == null) {
      setState(() {
        _error = null;
        _loading = true;
      });
      unawaited(_load());
      return;
    }
    setState(() {
      _error = null;
      _ready = false;
      _attempt++;
    });
  }

  @override
  void dispose() {
    _timeout?.cancel();
    if (_view case final view?) _registry.detach(view);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ensureKbShadTheme(
      context,
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) unawaited(_close());
        },
        child: Dialog.fullscreen(
          backgroundColor: kb.canvas,
          child: SafeArea(
            child: Column(
              children: [
                WindowDragArea(
                  child: Container(
                    height: kMacTitlebarHeight,
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border(
                        bottom: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    padding: const EdgeInsets.fromLTRB(12, 0, 14, 0),
                    child: Row(
                      children: [
                        const MacTrafficLightSpacer(),
                        Icon(LucideIcons.workflow, size: 15, color: kb.amber),
                        const SizedBox(width: 8),
                        Text(
                          '图表编辑器',
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _working
                              ? const KbLoadingStatus('正在保存…')
                              : Text(
                                  '在画布中编辑，完成后点击保存并退出',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    color: kb.fgMuted,
                                  ),
                                ),
                        ),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: _working ? null : _close,
                          child: const Text('关闭'),
                        ),
                      ],
                    ),
                  ),
                ),
                if (_error case final message?)
                  KbBanner(
                    tone: KbStatusTone.danger,
                    message: message,
                    trailing: _pending != null || !_ready
                        ? ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: _retry,
                            child: const Text('重试'),
                          )
                        : ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: () => setState(() => _error = null),
                            child: const Text('知道了'),
                          ),
                  ),
                Expanded(
                  child: _loading
                      ? const Center(
                          child: KbSpinner(size: 24, label: '正在读取图表'),
                        )
                      : !supportsEmbeddedWebViews
                      ? const Center(child: Text('此平台暂不支持图表编辑器。'))
                      : widget.sourceAssetId != null && _source == null
                      ? const SizedBox.shrink()
                      : buildEmbeddedWebView(
                          key: ValueKey(_attempt),
                          viewType: 'dontskb/drawio',
                          creationParams: {'source': _source},
                          onPlatformViewCreated: _created,
                          interactive: true,
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
