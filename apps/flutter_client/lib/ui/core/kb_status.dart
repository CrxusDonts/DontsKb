import 'package:flutter/widgets.dart';

import 'kb_motion.dart';
import 'kb_loading.dart';
import 'kb_tokens.dart';

/// Semantic tones for [KbStatusPill] and status indicators.
enum KbStatusTone { neutral, primary, success, warning, danger }

/// Small status dot that gently breathes when [breathing] is true and ambient
/// animations are allowed by [KbMotion.shouldAnimateAmbient].
///
/// Degrades to a static dot (zero running tickers) under reduced motion or
/// `KbMotion.disableContinuousAnimations = true`, keeping `pumpAndSettle()`
/// deterministic in tests.
class KbBreathingDot extends StatefulWidget {
  const KbBreathingDot({
    super.key,
    required this.color,
    this.size = 7,
    this.breathing = false,
  });

  final Color color;
  final double size;
  final bool breathing;

  @override
  State<KbBreathingDot> createState() => _KbBreathingDotState();
}

class _KbBreathingDotState extends State<KbBreathingDot>
    with TickerProviderStateMixin {
  AnimationController? _controller;
  CurvedAnimation? _curved;
  Animation<double>? _opacity;
  Animation<double>? _scale;
  bool _animating = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  @override
  void didUpdateWidget(covariant KbBreathingDot oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.breathing != widget.breathing) {
      _syncController();
    }
  }

  void _syncController() {
    final animate = widget.breathing && KbMotion.shouldAnimateAmbient(context);
    _animating = animate;
    if (animate) {
      var controller = _controller;
      if (controller == null) {
        controller = AnimationController(
          vsync: this,
          duration: const Duration(milliseconds: 1400),
        );
        _controller = controller;
        final curved = CurvedAnimation(
          parent: controller,
          curve: Curves.easeInOut,
        );
        _curved = curved;
        _opacity = Tween<double>(begin: 0.42, end: 1.0).animate(curved);
        _scale = Tween<double>(begin: 0.85, end: 1.0).animate(curved);
      }
      if (!controller.isAnimating) {
        controller.repeat(reverse: true);
      }
    } else {
      _controller?.stop(canceled: true);
      _controller?.reset();
    }
  }

  @override
  void dispose() {
    _curved?.dispose();
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final dot = SizedBox.square(
      dimension: widget.size,
      child: DecoratedBox(
        decoration: BoxDecoration(color: widget.color, shape: BoxShape.circle),
      ),
    );
    final controller = _controller;
    if (!_animating || controller == null) {
      return dot;
    }
    return AnimatedBuilder(
      animation: controller,
      builder: (context, child) {
        return Opacity(
          opacity: _opacity!.value,
          child: Transform.scale(scale: _scale!.value, child: child),
        );
      },
      child: dot,
    );
  }
}

/// Editorial status pill (`8px` radius + soft tinted fill)
/// that always pairs status color with visible [label] text.
class KbStatusPill extends StatelessWidget {
  const KbStatusPill({
    super.key,
    required this.label,
    this.tone = KbStatusTone.neutral,
    this.showDot = false,
    this.breathing = false,
    this.icon,
    this.padding = const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
  });

  final String label;
  final KbStatusTone tone;
  final bool showDot;
  final bool breathing;
  final IconData? icon;
  final EdgeInsetsGeometry padding;

  ({Color bg, Color fg, Color dot}) _palette(KbTokens kb) {
    return switch (tone) {
      KbStatusTone.neutral => (bg: kb.subtle, fg: kb.fgMuted, dot: kb.fgMuted),
      KbStatusTone.primary => (
        bg: kb.accentSoft,
        fg: kb.accentFg,
        dot: kb.accent,
      ),
      KbStatusTone.success => (
        bg: kb.successTint,
        fg: kb.success,
        dot: kb.success,
      ),
      KbStatusTone.warning => (
        bg: kb.warningTint,
        fg: kb.warning,
        dot: kb.warning,
      ),
      KbStatusTone.danger => (bg: kb.dangerTint, fg: kb.danger, dot: kb.danger),
    };
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final palette = _palette(kb);

    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: palette.bg,
        borderRadius: kb.borderRadiusMenuItem,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (showDot || breathing) ...<Widget>[
            if (breathing)
              KbSpinner(color: palette.dot)
            else
              KbBreathingDot(color: palette.dot),
            const SizedBox(width: 6),
          ] else if (icon != null) ...<Widget>[
            Icon(icon, size: 12, color: palette.fg),
            const SizedBox(width: 5),
          ],
          Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w500,
              height: 1.2,
              color: palette.fg,
            ),
          ),
        ],
      ),
    );
  }
}

/// Compact monospace diff line-count pill (`+N` / `-N`).
class KbDiffStatPill extends StatelessWidget {
  const KbDiffStatPill({
    super.key,
    required this.label,
    required this.added,
    this.horizontalPadding = 6,
  });

  final String label;
  final bool added;
  final double horizontalPadding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = added ? kb.successTint : kb.dangerTint;
    final fg = added ? kb.success : kb.danger;
    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: horizontalPadding,
        vertical: 1.5,
      ),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(5),
      ),
      child: Text(
        label,
        style: kb.monoTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.2,
          color: fg,
        ),
      ),
    );
  }
}
