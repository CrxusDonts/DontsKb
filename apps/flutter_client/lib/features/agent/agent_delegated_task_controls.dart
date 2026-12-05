// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';

class AgentDelegatedRunningAmberDot extends StatefulWidget {
  const AgentDelegatedRunningAmberDot({super.key, required this.color});

  final Color color;

  @override
  State<AgentDelegatedRunningAmberDot> createState() =>
      _AgentDelegatedRunningAmberDotState();
}

class _AgentDelegatedRunningAmberDotState
    extends State<AgentDelegatedRunningAmberDot>
    with SingleTickerProviderStateMixin {
  AnimationController? _controller;
  bool _animating = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  void _syncController() {
    final animate = KbMotion.shouldAnimateAmbient(context);
    _animating = animate;
    if (animate) {
      final controller = _controller ??= AnimationController(
        vsync: this,
        duration: const Duration(milliseconds: 1600),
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
    final core = SizedBox.square(
      dimension: 7,
      child: DecoratedBox(
        decoration: BoxDecoration(color: widget.color, shape: BoxShape.circle),
      ),
    );
    final controller = _controller;
    if (!_animating || controller == null) {
      return SizedBox.square(
        dimension: 15,
        child: Stack(
          alignment: Alignment.center,
          children: <Widget>[
            SizedBox.square(
              dimension: 13,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: widget.color.withValues(alpha: 0.2),
                  shape: BoxShape.circle,
                ),
              ),
            ),
            core,
          ],
        ),
      );
    }
    return SizedBox.square(
      dimension: 15,
      child: Stack(
        alignment: Alignment.center,
        children: <Widget>[
          AnimatedBuilder(
            animation: controller,
            builder: (context, _) {
              final t = Curves.easeOut.transform(controller.value);
              final scale = 1.0 + t * 1.1;
              final opacity = (1.0 - t) * 0.45;
              return Transform.scale(
                scale: scale,
                child: SizedBox.square(
                  dimension: 7,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: widget.color.withValues(alpha: opacity),
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              );
            },
          ),
          core,
        ],
      ),
    );
  }
}

/// Compact pill quick action (`单停` / `重试`).
///
/// Strictly honors `#115`: never uses a widthless `Container(alignment: Alignment.center)`;
/// uses `Center(widthFactor: 1, heightFactor: 1)` + `Row(mainAxisSize: MainAxisSize.min)`
/// so the capsule stays naturally sized inside a horizontal row.
class AgentDelegatedQuickAction extends StatefulWidget {
  const AgentDelegatedQuickAction({
    super.key,
    required this.label,
    required this.foreground,
    required this.hoverForeground,
    required this.background,
    required this.hoverBackground,
    required this.compact,
    this.busy = false,
    this.onTap,
  });

  final String label;
  final Color foreground;
  final Color hoverForeground;
  final Color background;
  final Color hoverBackground;
  final bool compact;
  final bool busy;
  final VoidCallback? onTap;

  @override
  State<AgentDelegatedQuickAction> createState() =>
      _AgentDelegatedQuickActionState();
}

class _AgentDelegatedQuickActionState extends State<AgentDelegatedQuickAction> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final fg = !enabled
        ? kb.ink3
        : _hovered
        ? widget.hoverForeground
        : widget.foreground;
    final bg = _hovered && enabled ? widget.hoverBackground : widget.background;

    return Semantics(
      button: true,
      enabled: enabled,
      label: widget.label,
      child: MouseRegion(
        cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          // Absorb taps even while disabled/busy so tapping does not bubble to the row.
          onTap: widget.onTap ?? () {},
          child: ConstrainedBox(
            constraints: BoxConstraints(
              minHeight: widget.compact ? 44 : 24,
              minWidth: widget.compact ? 44 : 0,
            ),
            child: Center(
              widthFactor: 1,
              heightFactor: 1,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 3.5,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (widget.busy) ...<Widget>[
                        KbSpinner(size: 10, color: fg),
                        const SizedBox(width: 4),
                      ],
                      Text(
                        widget.label,
                        maxLines: 1,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w500,
                          height: 1.2,
                          color: fg,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
