import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'agent_workspace_text.dart';

enum _Backdrop { theme, light, dark }

enum _Zoom { smaller, fit, larger }

class AgentWorkspaceImage extends StatefulWidget {
  const AgentWorkspaceImage({
    super.key,
    required this.bytes,
    required this.fileName,
    this.svgSource,
  });

  final Uint8List bytes;
  final String fileName;
  final String? svgSource;

  @override
  State<AgentWorkspaceImage> createState() => _AgentWorkspaceImageState();
}

class _AgentWorkspaceImageState extends State<AgentWorkspaceImage> {
  final _transformation = TransformationController();
  _Backdrop _backdrop = _Backdrop.theme;
  bool _showSource = false;
  MethodChannel? _svg;
  bool? _svgReady;
  Key _svgViewKey = UniqueKey();

  Color get _background => switch (_backdrop) {
    _Backdrop.theme => Theme.of(context).colorScheme.surface,
    _Backdrop.light => const Color(0xfffaf8f5),
    _Backdrop.dark => const Color(0xff191715),
  };

  int get _rgb => _background.toARGB32() & 0xffffff;
  bool get _isSvg => widget.svgSource != null;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_svgReady == true && _backdrop == _Backdrop.theme) {
      _updateSvg('backdrop', _rgb);
    }
  }

  @override
  void dispose() {
    _transformation.dispose();
    super.dispose();
  }

  void _restartSvg() {
    _svg = null;
    _svgReady = null;
    _svgViewKey = UniqueKey();
  }

  Future<void> _attachSvg(int id) async {
    final channel = MethodChannel('dontskb/svg-preview/$id');
    _svg = channel;
    var ready = false;
    try {
      ready =
          await channel
              .invokeMethod<bool>('waitForImage')
              .timeout(const Duration(seconds: 10)) ==
          true;
      if (ready && mounted && identical(_svg, channel)) {
        await channel.invokeMethod<void>('backdrop', _rgb);
      }
    } on Exception {
      ready = false;
    }
    if (mounted && identical(_svg, channel)) {
      setState(() => _svgReady = ready);
    }
  }

  Future<void> _updateSvg(String method, Object argument) async {
    final channel = _svg;
    if (_svgReady != true || channel == null) return;
    try {
      await channel.invokeMethod<void>(method, argument);
    } on Exception {
      if (mounted && identical(_svg, channel)) {
        setState(() => _svgReady = false);
      }
    }
  }

  void _selectBackdrop(_Backdrop value) {
    setState(() => _backdrop = value);
    _updateSvg('backdrop', _rgb);
  }

  void _zoom(_Zoom action) {
    if (_isSvg) {
      _updateSvg('zoom', action.name);
      return;
    }
    if (action == _Zoom.fit) {
      _transformation.value = Matrix4.identity();
      return;
    }
    final current = _transformation.value.getMaxScaleOnAxis();
    final factor = action == _Zoom.larger ? 1.25 : 0.8;
    final next = (current * factor).clamp(0.5, 6.0);
    final translation = _transformation.value.getTranslation();
    _transformation.value = Matrix4.diagonal3Values(next, next, 1)
      ..setTranslationRaw(translation.x, translation.y, 0);
  }

  @override
  Widget build(BuildContext context) {
    final canZoom = !_isSvg || _svgReady == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (_isSvg)
              AgentWorkspacePreviewMode(
                label: 'SVG 显示方式',
                primary: '预览',
                showSource: _showSource,
                onChanged: (value) => setState(() {
                  _showSource = value;
                  _restartSvg();
                }),
              ),
            if (!_showSource) ...[
              SegmentedButton<_Backdrop>(
                segments: const [
                  ButtonSegment(value: _Backdrop.theme, label: Text('跟随主题')),
                  ButtonSegment(value: _Backdrop.light, label: Text('浅色底')),
                  ButtonSegment(value: _Backdrop.dark, label: Text('深色底')),
                ],
                selected: {_backdrop},
                showSelectedIcon: false,
                onSelectionChanged: (selected) =>
                    _selectBackdrop(selected.single),
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: '缩小',
                    onPressed: canZoom ? () => _zoom(_Zoom.smaller) : null,
                    icon: const Icon(Icons.zoom_out),
                  ),
                  IconButton(
                    tooltip: '适应窗口',
                    onPressed: canZoom ? () => _zoom(_Zoom.fit) : null,
                    icon: const Icon(Icons.fit_screen_outlined),
                  ),
                  IconButton(
                    tooltip: '放大',
                    onPressed: canZoom ? () => _zoom(_Zoom.larger) : null,
                    icon: const Icon(Icons.zoom_in),
                  ),
                ],
              ),
            ],
          ],
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _showSource
              ? AgentWorkspaceSource(
                  source: widget.svgSource!,
                  languageHint: 'xml',
                )
              : ColoredBox(
                  color: _background,
                  child: _isSvg ? _svgPreview() : _raster(),
                ),
        ),
      ],
    );
  }

  Widget _raster() => InteractiveViewer(
    transformationController: _transformation,
    minScale: 0.5,
    maxScale: 6,
    child: Center(
      child: Image.memory(
        widget.bytes,
        semanticLabel: widget.fileName,
        errorBuilder: (_, error, stack) => const Text('图片无法预览'),
      ),
    ),
  );

  Widget _svgPreview() {
    if (!Platform.isMacOS) {
      return const Center(child: Text('此平台暂不支持 SVG 图像预览，可查看源码或下载。'));
    }
    final viewKey = _svgViewKey;
    return Stack(
      fit: StackFit.expand,
      children: [
        if (_svgReady != false)
          Semantics(
            label: widget.fileName,
            image: true,
            child: AppKitView(
              key: viewKey,
              viewType: 'dontskb/svg-preview',
              creationParamsCodec: const StandardMessageCodec(),
              creationParams: {'bytes': widget.bytes, 'backdrop': _rgb},
              onPlatformViewCreated: (id) {
                if (mounted && identical(viewKey, _svgViewKey)) _attachSvg(id);
              },
            ),
          ),
        if (_svgReady == null)
          const Align(
            alignment: Alignment.bottomCenter,
            child: Text('正在加载 SVG…'),
          ),
        if (_svgReady == false)
          Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('SVG 无法预览，可查看源码或下载。'),
                TextButton(
                  onPressed: () => setState(_restartSvg),
                  child: const Text('重新显示图像'),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
