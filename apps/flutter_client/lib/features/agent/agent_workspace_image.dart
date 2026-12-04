// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../app/workspace_theme.dart';
import '../../platform/platform_view_helper.dart';
import '../../ui/core/ui_core.dart';
import 'agent_workspace_text.dart';

enum _Backdrop { theme, light, dark }

enum _Zoom { smaller, fit, larger }

class AgentWorkspaceImage extends StatefulWidget {
  const AgentWorkspaceImage({
    super.key,
    required this.bytes,
    required this.fileName,
    this.svgSource,
    this.showSource,
    this.onShowSourceChanged,
    this.framed = false,
  });

  final Uint8List bytes;
  final String fileName;
  final String? svgSource;
  final bool? showSource;
  final ValueChanged<bool>? onShowSourceChanged;
  final bool framed;

  @override
  State<AgentWorkspaceImage> createState() => _AgentWorkspaceImageState();
}

class _AgentWorkspaceImageState extends State<AgentWorkspaceImage> {
  final _transformation = TransformationController();
  _Backdrop _backdrop = _Backdrop.theme;
  bool _showSource = false;
  int _zoomPercent = 100;
  MethodChannel? _svg;
  bool? _svgReady;
  Key _svgViewKey = UniqueKey();

  bool get _isShowingSource => _isSvg && (widget.showSource ?? _showSource);

  Color get _background => switch (_backdrop) {
    _Backdrop.theme => context.kb.surface,
    _Backdrop.light => const Color(0xfffaf8f5),
    _Backdrop.dark => const Color(0xff191715),
  };

  int get _rgb => _background.toARGB32() & 0xffffff;
  bool get _isSvg => widget.svgSource != null;

  @override
  void initState() {
    super.initState();
    _transformation.addListener(_syncZoomPercent);
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_isSvg && oldWidget.svgSource != widget.svgSource) {
      _restartSvg();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_svgReady == true && _backdrop == _Backdrop.theme) {
      _updateSvg('backdrop', _rgb);
    }
  }

  @override
  void dispose() {
    _transformation.removeListener(_syncZoomPercent);
    _transformation.dispose();
    super.dispose();
  }

  void _syncZoomPercent() {
    final next = (_transformation.value.getMaxScaleOnAxis() * 100).round();
    if (mounted && next != _zoomPercent) {
      setState(() => _zoomPercent = next);
    }
  }

  void _setShowSource(bool value) {
    if (widget.onShowSourceChanged case final callback?) {
      callback(value);
    } else {
      setState(() => _showSource = value);
    }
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
    final kb = context.kb;
    final canZoom = !_isSvg || _svgReady == true;
    final controlled = widget.showSource != null;
    final showTopBar = !_isShowingSource || (_isSvg && !controlled);

    return ensureKbShadTheme(
      context,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (showTopBar)
            Container(
              padding: widget.framed
                  ? const EdgeInsets.symmetric(horizontal: 10, vertical: 6)
                  : const EdgeInsets.only(bottom: 8),
              decoration: widget.framed
                  ? BoxDecoration(
                      color: kb.panel,
                      border: Border(bottom: BorderSide(color: kb.line)),
                    )
                  : null,
              child: Wrap(
                spacing: 10,
                runSpacing: 6,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (_isSvg && !controlled)
                        AgentWorkspacePreviewMode(
                          label: 'SVG 显示方式',
                          primary: '预览',
                          showSource: _isShowingSource,
                          compact: true,
                          onChanged: _setShowSource,
                        ),
                      if (!_isShowingSource)
                        Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            color: kb.subtle,
                            borderRadius: kb.borderRadiusControl,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              for (final option in const [
                                (_Backdrop.theme, '跟随主题'),
                                (_Backdrop.light, '浅色底'),
                                (_Backdrop.dark, '深色底'),
                              ])
                                MouseRegion(
                                  cursor: SystemMouseCursors.click,
                                  child: GestureDetector(
                                    behavior: HitTestBehavior.opaque,
                                    onTap: () => _selectBackdrop(option.$1),
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: _backdrop == option.$1
                                            ? kb.surface
                                            : Colors.transparent,
                                        borderRadius: kb.borderRadiusMenuItem,
                                        boxShadow: _backdrop == option.$1
                                            ? kb.shadowCard
                                            : null,
                                      ),
                                      child: Text(
                                        option.$2,
                                        style: kb.uiTextStyle(
                                          fontSize: 11.5,
                                          fontWeight: _backdrop == option.$1
                                              ? FontWeight.w600
                                              : FontWeight.w400,
                                          color: _backdrop == option.$1
                                              ? kb.fg
                                              : kb.fgMuted,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                    ],
                  ),
                  if (!_isShowingSource)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        WorkspaceIconButton(
                          tooltip: '缩小',
                          icon: LucideIcons.zoomOut,
                          size: 26,
                          iconSize: 14,
                          onPressed: canZoom
                              ? () => _zoom(_Zoom.smaller)
                              : null,
                        ),
                        if (!_isSvg)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Text(
                              '$_zoomPercent%',
                              style: kb.monoTextStyle(
                                fontSize: 11,
                                color: kb.fgMuted,
                              ),
                            ),
                          ),
                        WorkspaceIconButton(
                          tooltip: '适应窗口',
                          icon: LucideIcons.maximize2,
                          size: 26,
                          iconSize: 13.5,
                          onPressed: canZoom ? () => _zoom(_Zoom.fit) : null,
                        ),
                        WorkspaceIconButton(
                          tooltip: '放大',
                          icon: LucideIcons.zoomIn,
                          size: 26,
                          iconSize: 14,
                          onPressed: canZoom ? () => _zoom(_Zoom.larger) : null,
                        ),
                      ],
                    ),
                ],
              ),
            ),
          Expanded(
            child: _isSvg
                ? IndexedStack(
                    index: _isShowingSource ? 1 : 0,
                    children: [
                      ColoredBox(color: _background, child: _svgPreview()),
                      AgentWorkspaceSource(
                        source: widget.svgSource!,
                        languageHint: 'xml',
                        framed: widget.framed,
                      ),
                    ],
                  )
                : ColoredBox(color: _background, child: _raster()),
          ),
        ],
      ),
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
    if (!supportsEmbeddedWebViews) {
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
            child: buildEmbeddedWebView(
              key: viewKey,
              viewType: 'dontskb/svg-preview',
              creationParams: {'bytes': widget.bytes, 'backdrop': _rgb},
              onPlatformViewCreated: (id) {
                if (mounted && identical(viewKey, _svgViewKey)) _attachSvg(id);
              },
            ),
          ),
        if (_svgReady == null)
          Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Semantics(
                label: '正在加载 SVG',
                child: ExcludeSemantics(
                  child: KbSkeleton(
                    enabled: true,
                    child: Container(
                      width: 88,
                      height: 10,
                      decoration: BoxDecoration(
                        color: context.kb.line,
                        borderRadius: context.kb.borderRadiusMenuItem,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        if (_svgReady == false)
          Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('SVG 无法预览，可查看源码或下载。'),
                const SizedBox(height: 8),
                ShadButton.outline(
                  size: ShadButtonSize.sm,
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
