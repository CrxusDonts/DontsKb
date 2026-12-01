import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../platform/platform_view_helper.dart';
import '../../ui/core/ui_core.dart';
import 'blog_preview.dart';

class BlogPreviewDialog extends StatefulWidget {
  const BlogPreviewDialog({
    super.key,
    required this.preview,
    required this.warnings,
    required this.isSite,
    required this.onConfirm,
  });
  final PreparedBlogPreview preview;
  final String warnings;
  final bool isSite;
  final VoidCallback onConfirm;
  @override
  State<BlogPreviewDialog> createState() => _BlogPreviewDialogState();
}

class _BlogPreviewDialogState extends State<BlogPreviewDialog> {
  static const _channel = MethodChannel('dontskb/blog-preview-events');
  static final _listeners = <int, void Function(bool)>{};
  static final _early = <int, bool>{};
  static bool _installed = false;
  int? _viewId;
  bool ready = false;
  bool failed = false;
  Timer? timeout;

  @override
  void initState() {
    super.initState();
    if (!_installed) {
      _installed = true;
      _channel.setMethodCallHandler((call) async {
        final args = call.arguments;
        if (args is! Map ||
            args['viewId'] is! int ||
            !{'ready', 'failed'}.contains(call.method)) {
          return;
        }
        final id = args['viewId'] as int;
        final success = call.method == 'ready';
        final listener = _listeners[id];
        if (listener == null) {
          _early[id] = success;
          if (_early.length > 20) _early.remove(_early.keys.first);
        } else {
          listener(success);
        }
      });
    }
    timeout = Timer(const Duration(seconds: 15), () {
      if (mounted && !ready) setState(() => failed = true);
    });
  }

  void _created(int id) {
    _viewId = id;
    void apply(bool success) {
      if (!mounted) return;
      setState(() {
        if (!success) {
          failed = true;
          ready = false;
        } else if (!failed) {
          ready = true;
          timeout?.cancel();
        }
      });
    }

    _listeners[id] = apply;
    final early = _early.remove(id);
    if (early != null) apply(early);
  }

  @override
  void dispose() {
    timeout?.cancel();
    if (_viewId != null) {
      _listeners.remove(_viewId);
      _early.remove(_viewId);
    }
    super.dispose();
  }

  Widget _wrapShad(BuildContext context, Widget child) {
    if (ShadTheme.maybeOf(context) != null) return child;
    return ShadTheme(
      data: workspaceShadTheme(Theme.of(context).brightness),
      child: child,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final canConfirm = ready && !failed;

    return _wrapShad(
      context,
      ShadDialog(
        constraints: const BoxConstraints(maxWidth: 860),
        closeIcon: const SizedBox.shrink(),
        title: Row(
          children: <Widget>[
            Expanded(child: Text(widget.isSite ? '站点发布预览' : '文章发布预览')),
            KbStatusPill(
              label: failed
                  ? '加载失败'
                  : ready
                  ? '预览就绪'
                  : '加载中…',
              tone: failed
                  ? KbStatusTone.danger
                  : ready
                  ? KbStatusTone.success
                  : KbStatusTone.neutral,
            ),
          ],
        ),
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(context),
            child: const Text('取消'),
          ),
          ShadButton(
            size: ShadButtonSize.sm,
            enabled: canConfirm,
            onPressed: canConfirm ? widget.onConfirm : null,
            child: const Text('确认发布'),
          ),
        ],
        child: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: SizedBox(
            width: (MediaQuery.sizeOf(context).width - 48).clamp(360.0, 800.0),
            height: (MediaQuery.sizeOf(context).height * 0.78).clamp(
              280.0,
              540.0,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (widget.warnings.isNotEmpty)
                  Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 9,
                    ),
                    decoration: BoxDecoration(
                      color: kb.warningTint,
                      borderRadius: kb.borderRadiusSurface,
                      border: Border.all(
                        color: kb.warning.withValues(alpha: 0.3),
                      ),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Icon(
                            LucideIcons.triangleAlert,
                            size: 14,
                            color: kb.warning,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            widget.warnings,
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              height: 1.45,
                              color: kb.warning,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (failed)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(
                      '预览未能完整加载，请关闭后重试。',
                      style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
                    ),
                  )
                else if (!ready)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Semantics(
                      label: '正在加载预览',
                      child: ExcludeSemantics(
                        child: KbSkeleton(
                          enabled: true,
                          child: Container(
                            width: 120,
                            height: 12,
                            decoration: BoxDecoration(
                              color: kb.line,
                              borderRadius: kb.borderRadiusMenuItem,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                // Do not wrap AppKitView in Opacity/Transform animations.
                Expanded(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.paper,
                      border: Border.all(color: kb.line.withValues(alpha: 0.7)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(1),
                      child: supportsEmbeddedWebViews
                          ? buildEmbeddedWebView(
                              viewType: 'dontskb/blog-preview',
                              creationParams: widget.preview.toMessage(),
                              onPlatformViewCreated: _created,
                            )
                          : const KbEmptyState(
                              icon: LucideIcons.globe,
                              title: '此平台暂不支持博客预览。',
                            ),
                    ),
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
