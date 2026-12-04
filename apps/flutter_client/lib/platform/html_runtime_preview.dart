import 'dart:async';

import 'package:flutter/foundation.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'platform_view_helper.dart';

typedef _HtmlPreviewReport = ({String status, int externalOriginCount});

/// A disposable HTML runtime with a sandboxed, separately hosted WebKit view.
class HtmlRuntimePreview extends StatefulWidget {
  const HtmlRuntimePreview({
    super.key,
    required this.html,
    this.externalResources = false,
    this.excludedOrigins = const [],
    this.onExternalOriginCount,
    this.height,
  });

  final String html;
  final bool externalResources;
  final List<String> excludedOrigins;
  final ValueChanged<int>? onExternalOriginCount;
  final double? height;

  @override
  State<HtmlRuntimePreview> createState() => _HtmlRuntimePreviewState();
}

class _HtmlRuntimePreviewState extends State<HtmlRuntimePreview> {
  static const _channel = MethodChannel('dontskb/html-preview-events');
  static final _listeners = <int, void Function(_HtmlPreviewReport)>{};
  static final _early = <int, _HtmlPreviewReport>{};
  static bool _installed = false;
  int? _viewId;
  Brightness? _brightness;
  String _status = 'loading';
  Timer? _timeout;
  Key _viewKey = UniqueKey();

  @override
  void initState() {
    super.initState();
    if (!_installed) {
      _installed = true;
      _channel.setMethodCallHandler((call) async {
        final args = call.arguments;
        if (call.method != 'status' ||
            args is! Map ||
            args['viewId'] is! int ||
            args['externalOriginCount'] is! int ||
            (args['externalOriginCount'] as int) < 0 ||
            !const {
              'ready',
              'blocked',
              'error',
              'timeout',
            }.contains(args['status'])) {
          return;
        }
        final id = args['viewId'] as int;
        final report = (
          status: args['status'] as String,
          externalOriginCount: args['externalOriginCount'] as int,
        );
        final listener = _listeners[id];
        if (listener != null) {
          listener(report);
        } else {
          _early[id] = report;
          if (_early.length > 20) _early.remove(_early.keys.first);
        }
      });
    }
    _startTimeout();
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
    if (id != null) {
      _listeners.remove(id);
      _early.remove(id);
    }
    _viewId = null;
  }

  void _restart() {
    _forgetView();
    _startTimeout();
    setState(() {
      _viewKey = UniqueKey();
      _status = 'loading';
    });
  }

  @override
  void didUpdateWidget(covariant HtmlRuntimePreview oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.html != oldWidget.html ||
        widget.externalResources != oldWidget.externalResources ||
        !listEquals(widget.excludedOrigins, oldWidget.excludedOrigins)) {
      _forgetView();
      _viewKey = UniqueKey();
      _status = 'loading';
      _startTimeout();
    }
  }

  void _created(int id) {
    _viewId = id;
    _syncAppearance();
    void apply(_HtmlPreviewReport report) {
      if (!mounted || _viewId != id || _status != 'loading') return;
      _timeout?.cancel();
      setState(() => _status = report.status);
      widget.onExternalOriginCount?.call(report.externalOriginCount);
    }

    _listeners[id] = apply;
    final early = _early.remove(id);
    if (early != null) apply(early);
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
    final statusText = switch (_status) {
      'blocked' => '部分资源受到限制，预览可能不完整',
      'timeout' => '预览未响应，可以重新运行',
      'error' => 'HTML 运行出错，可重新运行',
      _ => null,
    };
    return SizedBox(
      height: widget.height,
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
            },
            onPlatformViewCreated: (id) {
              if (mounted && identical(viewKey, _viewKey)) _created(id);
            },
          ),
          if (loading)
            Positioned.fill(
              child: IgnorePointer(
                child: ColoredBox(
                  color: kb.surface,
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
                                  color: kb.line,
                                  borderRadius: kb.borderRadiusMenuItem,
                                ),
                              ),
                              const Spacer(),
                              KbSpinner(size: 13, color: kb.fgMuted),
                            ],
                          ),
                          const SizedBox(height: 14),
                          Expanded(
                            child: Container(
                              width: double.infinity,
                              decoration: BoxDecoration(
                                color: kb.subtle,
                                borderRadius: kb.borderRadiusControl,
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
                  color: kb.surface,
                  borderRadius: kb.borderRadiusCard,
                  border: Border.all(color: kb.lineStrong),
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
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fg,
                        ),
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
