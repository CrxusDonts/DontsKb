import 'dart:async';

import 'package:flutter/foundation.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'platform_view_helper.dart';

sealed class _HtmlPreviewEvent {
  const _HtmlPreviewEvent();
}

final class _HtmlPreviewStatusEvent extends _HtmlPreviewEvent {
  const _HtmlPreviewStatusEvent({
    required this.status,
    required this.externalOriginCount,
  });

  final String status;
  final int externalOriginCount;
}

final class _HtmlPreviewHeightEvent extends _HtmlPreviewEvent {
  const _HtmlPreviewHeightEvent({required this.height});

  final double height;
}

/// A disposable HTML runtime with a sandboxed, separately hosted WebKit view.
class HtmlRuntimePreview extends StatefulWidget {
  const HtmlRuntimePreview({
    super.key,
    required this.html,
    this.externalResources = false,
    this.excludedOrigins = const [],
    this.onExternalOriginCount,
    this.height,
    this.autoHeight = false,
    this.minHeight = 120,
    this.maxHeight,
  });

  final String html;
  final bool externalResources;
  final List<String> excludedOrigins;
  final ValueChanged<int>? onExternalOriginCount;
  final double? height;
  final bool autoHeight;
  final double minHeight;
  final double? maxHeight;

  @override
  State<HtmlRuntimePreview> createState() => _HtmlRuntimePreviewState();
}

class _HtmlRuntimePreviewState extends State<HtmlRuntimePreview> {
  static const _channel = MethodChannel('dontskb/html-preview-events');
  static final _registry = PlatformViewEventRegistry<_HtmlPreviewEvent>(
    channel: _channel,
    decode: (call) {
      final args = call.arguments;
      if (args is! Map || args['viewId'] is! int) return null;
      final viewId = args['viewId'] as int;
      if (call.method == 'status') {
        if (args['externalOriginCount'] is! int ||
            (args['externalOriginCount'] as int) < 0 ||
            !const {
              'ready',
              'blocked',
              'error',
              'timeout',
            }.contains(args['status'])) {
          return null;
        }
        return (
          viewId: viewId,
          event: _HtmlPreviewStatusEvent(
            status: args['status'] as String,
            externalOriginCount: args['externalOriginCount'] as int,
          ),
        );
      }
      if (call.method == 'height') {
        final raw = args['height'];
        if (raw is! num || !raw.isFinite || raw <= 0) return null;
        return (
          viewId: viewId,
          event: _HtmlPreviewHeightEvent(height: raw.toDouble()),
        );
      }
      return null;
    },
  );
  int? _viewId;
  Brightness? _brightness;
  String _status = 'loading';
  double? _measuredHeight;
  Timer? _timeout;
  Key _viewKey = UniqueKey();

  @override
  void initState() {
    super.initState();
    _registry.ensureInitialized();
    _startTimeout();
  }

  double _clampAutoHeight(double raw) {
    final minH = widget.minHeight;
    final ceiling = widget.maxHeight ?? 1200.0;
    final maxH = ceiling < minH ? minH : ceiling;
    return raw.clamp(minH, maxH).toDouble();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final brightness = Theme.of(context).brightness;
    if (_brightness == brightness) return;
    _brightness = brightness;
    _syncAppearance();
  }

  void _syncAppearance() {
    final id = _viewId;
    if (id == null) return;
    unawaited(
      _channel.invokeMethod<void>('setAppearance', {
        'viewId': id,
        'dark': _brightness == Brightness.dark,
      }),
    );
  }

  void _startTimeout() {
    _timeout?.cancel();
    _timeout = Timer(const Duration(seconds: 15), () {
      if (mounted && _status == 'loading') setState(() => _status = 'timeout');
    });
  }

  void _forgetView() {
    final id = _viewId;
    if (id != null) _registry.detach(id);
    _viewId = null;
  }

  void _restart() {
    _forgetView();
    _startTimeout();
    setState(() {
      _viewKey = UniqueKey();
      _status = 'loading';
      _measuredHeight = null;
    });
  }

  @override
  void didUpdateWidget(covariant HtmlRuntimePreview oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.html != oldWidget.html ||
        widget.externalResources != oldWidget.externalResources ||
        widget.autoHeight != oldWidget.autoHeight ||
        !listEquals(widget.excludedOrigins, oldWidget.excludedOrigins)) {
      _forgetView();
      _viewKey = UniqueKey();
      _status = 'loading';
      _measuredHeight = null;
      _startTimeout();
    } else if (widget.autoHeight &&
        _measuredHeight != null &&
        (widget.minHeight != oldWidget.minHeight ||
            widget.maxHeight != oldWidget.maxHeight)) {
      _measuredHeight = _clampAutoHeight(_measuredHeight!);
    }
  }

  void _created(int id) {
    _viewId = id;
    _syncAppearance();
    void apply(_HtmlPreviewEvent event) {
      if (!mounted || _viewId != id) return;
      switch (event) {
        case _HtmlPreviewStatusEvent():
          if (_status != 'loading') return;
          _timeout?.cancel();
          setState(() => _status = event.status);
          widget.onExternalOriginCount?.call(event.externalOriginCount);
        case _HtmlPreviewHeightEvent():
          if (!widget.autoHeight) return;
          final next = _clampAutoHeight(event.height);
          final current = _measuredHeight;
          if (current != null && (next - current).abs() <= 2) return;
          setState(() => _measuredHeight = next);
      }
    }

    _registry.attach(id, apply);
  }

  @override
  void dispose() {
    _timeout?.cancel();
    _forgetView();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!supportsEmbeddedWebViews) {
      return const Center(child: Text('此平台暂不支持 HTML 预览。'));
    }
    final kb = context.kb;
    final viewKey = _viewKey;
    final loading = _status == 'loading';
    final effectiveHeight = widget.autoHeight
        ? (_measuredHeight ?? _clampAutoHeight(widget.height ?? 320))
        : widget.height;
    final statusText = switch (_status) {
      'blocked' => '部分资源受到限制，预览可能不完整',
      'timeout' => '预览未响应，可以重新运行',
      'error' => 'HTML 运行出错，可重新运行',
      _ => null,
    };
    return SizedBox(
      height: effectiveHeight,
      child: Stack(
        fit: StackFit.expand,
        children: [
          buildEmbeddedWebView(
            key: viewKey,
            viewType: 'dontskb/html-preview',
            creationParams: {
              'html': widget.html,
              'dark': _brightness == Brightness.dark,
              'externalResources': widget.externalResources,
              'excludedOrigins': widget.excludedOrigins,
              if (widget.autoHeight) 'autoHeight': true,
            },
            onPlatformViewCreated: (id) {
              if (mounted && identical(viewKey, _viewKey)) _created(id);
            },
          ),
          if (loading)
            Positioned.fill(
              child: IgnorePointer(
                child: ColoredBox(
                  color: kb.readingSurfaceSolid,
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: KbSkeleton(
                      enabled: true,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                height: 12,
                                width: 132,
                                decoration: BoxDecoration(
                                  color: kb.hairline,
                                  borderRadius: kb.borderRadiusRibbon,
                                ),
                              ),
                              const Spacer(),
                              KbSpinner(size: 13, color: kb.ink2),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Expanded(
                            child: Container(
                              width: double.infinity,
                              decoration: BoxDecoration(
                                color: kb.well,
                                borderRadius: kb.borderRadiusTile,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          if (statusText != null)
            Positioned(
              left: 12,
              right: 12,
              bottom: 12,
              child: Container(
                decoration: BoxDecoration(
                  color: kb.readingSurface,
                  borderRadius: kb.borderRadiusTile,
                  border: Border.all(color: kb.rimFlat, width: 0.5),
                  boxShadow: kb.shadowOverlay,
                ),
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        statusText,
                        style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                      ),
                    ),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _restart,
                      child: const Text('重新运行'),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
