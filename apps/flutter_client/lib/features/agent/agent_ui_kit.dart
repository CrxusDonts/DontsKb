import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'agent_mobile_layout.dart';

export '../../app/workspace_theme.dart' show ensureKbShadTheme;
export 'agent_citations.dart';
export 'agent_markdown_view.dart';
export 'agent_status_meta.dart';

/// Shows an adaptive Native modal surface: a 28px top-rounded reading sheet
/// with SafeArea & keyboard inset padding on compact/mobile viewports, or a
/// 28px WebView-safe dialog on desktop viewports.
Future<T?> showAgentAdaptiveSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  String? title,
  Widget? headerTrailing,
  double maxDialogWidth = 480,
  double maxDialogHeight = 580,
  double maxSheetHeightFactor = 0.88,
  EdgeInsetsGeometry contentPadding = const EdgeInsets.fromLTRB(16, 8, 16, 16),
  bool barrierDismissible = true,
  bool scrollable = false,
}) {
  final compact = agentUsesTouchUi(context) || isCompactViewport(context);
  if (compact) {
    return showKbBottomSheet<T>(
      context: context,
      isDismissible: barrierDismissible,
      enableDrag: barrierDismissible,
      builder: (sheetContext) {
        final kb = sheetContext.kb;
        final size = MediaQuery.sizeOf(sheetContext);
        final viewInsets = MediaQuery.viewInsetsOf(sheetContext);
        final body = Padding(
          padding: contentPadding,
          child: builder(sheetContext),
        );
        return ensureKbShadTheme(
          sheetContext,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: EdgeInsets.only(bottom: viewInsets.bottom),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight:
                      (size.height - viewInsets.bottom) * maxSheetHeightFactor,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    const KbSheetGrabber(),
                    if (title != null || headerTrailing != null) ...<Widget>[
                      Padding(
                        padding: const EdgeInsets.fromLTRB(18, 2, 12, 10),
                        child: Row(
                          children: <Widget>[
                            if (title != null)
                              Expanded(
                                child: Text(
                                  title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w600,
                                    color: kb.ink,
                                  ),
                                ),
                              )
                            else
                              const Spacer(),
                            ?headerTrailing,
                          ],
                        ),
                      ),
                      Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    ],
                    Flexible(
                      fit: FlexFit.loose,
                      child: scrollable
                          ? SingleChildScrollView(child: body)
                          : body,
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
  return showKbDialog<T>(
    context: context,
    barrierDismissible: barrierDismissible,
    builder: (dialogContext) {
      final kb = dialogContext.kb;
      final viewport = MediaQuery.sizeOf(dialogContext);
      final body = Padding(
        padding: contentPadding,
        child: builder(dialogContext),
      );
      return ensureKbShadTheme(
        dialogContext,
        child: Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          insetPadding: const EdgeInsets.symmetric(
            horizontal: 24,
            vertical: 24,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, maxDialogWidth),
              maxHeight: math.min(viewport.height * 0.86, maxDialogHeight),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (title != null || headerTrailing != null) ...<Widget>[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 16, 14, 12),
                    child: Row(
                      children: <Widget>[
                        if (title != null)
                          Expanded(
                            child: Text(
                              title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                          )
                        else
                          const Spacer(),
                        ?headerTrailing,
                      ],
                    ),
                  ),
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                ],
                Flexible(
                  fit: FlexFit.loose,
                  child: scrollable ? SingleChildScrollView(child: body) : body,
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

/// Realistic conversation-shaped skeleton (right-aligned user prompt bubble +
/// left-aligned assistant answer lines) shown while switching conversations.
class AgentConversationSkeleton extends StatelessWidget {
  const AgentConversationSkeleton({super.key, this.maxContentWidth = 960.0});

  final double maxContentWidth;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxContentWidth),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
          child: KbSkeleton(
            enabled: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Align(
                  alignment: Alignment.centerRight,
                  child: Container(
                    width: 240,
                    height: 38,
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: BorderRadius.circular(20),
                    ),
                  ),
                ),
                const SizedBox(height: 24),
                Container(
                  height: 14,
                  width: 180,
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: kb.borderRadiusRibbon,
                  ),
                ),
                const SizedBox(height: 12),
                for (final factor in const <double>[1.0, 0.92, 0.78]) ...<Widget>[
                  FractionallySizedBox(
                    alignment: Alignment.centerLeft,
                    widthFactor: factor,
                    child: Container(
                      height: 13,
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusRibbon,
                      ),
                    ),
                  ),
                  const SizedBox(height: 9),
                ],
                const SizedBox(height: 10),
                Container(
                  height: 88,
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: kb.borderRadiusTile,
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

/// Quiet Native skeleton block replacing jarring linear progress bars.
class AgentLoadingPlaceholder extends StatelessWidget {
  const AgentLoadingPlaceholder({
    super.key,
    this.lines = 2,
    this.padding = const EdgeInsets.symmetric(vertical: 8),
  });

  final int lines;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: padding,
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (var i = 0; i < lines; i++) ...<Widget>[
              Container(
                height: 12,
                width: i == lines - 1 ? 140 : double.infinity,
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusRibbon,
                ),
              ),
              if (i < lines - 1) const SizedBox(height: 8),
            ],
          ],
        ),
      ),
    );
  }
}

class AgentMenuOption extends StatefulWidget {
  const AgentMenuOption({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<AgentMenuOption> createState() => _AgentMenuOptionState();
}

class _AgentMenuOptionState extends State<AgentMenuOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = agentUsesTouchUi(context) || isCompactViewport(context);
    final bg = widget.selected
        ? kb.tint
        : _hovered
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: compact ? 44 : 30),
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 10 : 8,
            vertical: compact ? 10 : 5,
          ),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 18,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 14, color: kb.amber)
                    : null,
              ),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.tintFg : kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Subtle Native text shimmer sweep matching Cuelark `TextShimmer`.
///
/// Strictly guarded by [KbMotion.shouldAnimateAmbient]: degrades to plain
/// static [Text] with zero active tickers under reduced motion or
/// `KbMotion.disableContinuousAnimations = true` so `pumpAndSettle()` never
/// hangs.
class KbTextShimmer extends StatefulWidget {
  const KbTextShimmer({
    super.key,
    required this.text,
    this.style,
    this.maxLines = 1,
    this.overflow = TextOverflow.ellipsis,
    this.active = true,
    this.duration = const Duration(milliseconds: 1800),
  });

  final String text;
  final TextStyle? style;
  final int? maxLines;
  final TextOverflow overflow;
  final bool active;
  final Duration duration;

  @override
  State<KbTextShimmer> createState() => _KbTextShimmerState();
}

class _KbTextShimmerState extends State<KbTextShimmer>
    with SingleTickerProviderStateMixin {
  AnimationController? _controller;
  bool _animating = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  @override
  void didUpdateWidget(covariant KbTextShimmer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.active != widget.active ||
        oldWidget.duration != widget.duration) {
      if (_controller != null && oldWidget.duration != widget.duration) {
        _controller!.duration = widget.duration;
      }
      _syncController();
    }
  }

  void _syncController() {
    final animate = widget.active && KbMotion.shouldAnimateAmbient(context);
    _animating = animate;
    if (animate) {
      final controller = _controller ??= AnimationController(
        vsync: this,
        duration: widget.duration,
      );
      if (!controller.isAnimating) {
        controller.repeat();
      }
    } else {
      _controller?.stop(canceled: true);
      _controller?.reset();
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final resolvedStyle =
        widget.style ?? kb.uiTextStyle(fontSize: 12, color: kb.fgMuted);
    final child = Text(
      widget.text,
      maxLines: widget.maxLines,
      overflow: widget.overflow,
      style: resolvedStyle,
    );
    final controller = _controller;
    if (!_animating || controller == null) {
      return child;
    }
    final baseColor = resolvedStyle.color ?? kb.fgMuted;
    final highlightColor = Color.lerp(baseColor, kb.ink, 0.78) ?? kb.ink;
    return AnimatedBuilder(
      animation: controller,
      child: child,
      builder: (context, inner) {
        final sweep = -0.6 + controller.value * 2.2;
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (bounds) => LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            stops: <double>[
              (sweep - 0.25).clamp(0.0, 1.0),
              sweep.clamp(0.0, 1.0),
              (sweep + 0.25).clamp(0.0, 1.0),
            ],
            colors: <Color>[baseColor, highlightColor, baseColor],
          ).createShader(bounds),
          child: inner,
        );
      },
    );
  }
}
