import 'dart:async';
import 'dart:math' as math;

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
  static final _registry = PlatformViewEventRegistry<bool>(
    channel: const MethodChannel('dontskb/blog-preview-events'),
    decode: (call) {
      final args = call.arguments;
      if (args is! Map ||
          args['viewId'] is! int ||
          !{'ready', 'failed'}.contains(call.method)) {
        return null;
      }
      return (viewId: args['viewId'] as int, event: call.method == 'ready');
    },
  );
  int? _viewId;
  bool ready = false;
  bool failed = false;
  Timer? timeout;

  @override
  void initState() {
    super.initState();
    _registry.ensureInitialized();
    timeout = Timer(const Duration(seconds: 15), () {
      if (mounted && !ready) setState(() => failed = true);
    });
  }

  void _created(int id) {
    _viewId = id;
    _registry.attach(id, (success) {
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
    });
  }

  @override
  void dispose() {
    timeout?.cancel();
    if (_viewId case final id?) _registry.detach(id);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final canConfirm = ready && !failed;

    return ensureKbShadTheme(
      context,
      child: ShadDialog(
        constraints: const BoxConstraints(maxWidth: 860),
        closeIcon: const SizedBox.shrink(),
        title: Row(
          children: <Widget>[
            Expanded(child: Text(widget.isSite ? '站点发布预览' : '文章发布预览')),
            if (!failed && !ready)
              const KbLoadingStatus('加载中…')
            else
              KbStatusPill(
                label: failed ? '加载失败' : '预览就绪',
                tone: failed ? KbStatusTone.danger : KbStatusTone.success,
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
            width: math.min(
              math.max(0.0, MediaQuery.sizeOf(context).width - 48),
              800.0,
            ),
            height: math.min(
              math.max(0.0, MediaQuery.sizeOf(context).height * 0.78),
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
                      borderRadius: kb.borderRadiusRibbon,
                      border: Border.all(
                        color: kb.warning.withValues(alpha: 0.3),
                        width: 0.5,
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
                // Do not wrap AppKitView in Opacity/Transform/BackdropFilter.
                Expanded(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border.all(color: kb.hairline, width: 0.5),
                      borderRadius: kb.borderRadiusRibbon,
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
