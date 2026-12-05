import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Native arc spinner in logical pixels. Supply a [label] when standing alone.
class KbSpinner extends StatefulWidget {
  const KbSpinner({super.key, this.size = 16, this.color, this.label});

  final double size;
  final Color? color;
  final String? label;

  @override
  State<KbSpinner> createState() => _KbSpinnerState();
}

class _KbSpinnerState extends State<KbSpinner>
    with SingleTickerProviderStateMixin {
  late final _turn = AnimationController(
    duration: const Duration(seconds: 1),
    vsync: this,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.shouldAnimateAmbient(context)) {
      if (!_turn.isAnimating) _turn.repeat();
    } else if (_turn.isAnimating) {
      _turn.reset();
    }
  }

  @override
  Widget build(BuildContext context) {
    final color =
        widget.color ??
        DefaultTextStyle.of(context).style.color ??
        IconTheme.of(context).color ??
        KbTokens.of(context).ink2;
    final ring = SizedBox.square(
      dimension: widget.size,
      child: RotationTransition(
        turns: _turn,
        child: CustomPaint(painter: _RingPainter(color)),
      ),
    );
    return widget.label == null
        ? ExcludeSemantics(child: ring)
        : Semantics(label: widget.label, liveRegion: true, child: ring);
  }

  @override
  void dispose() {
    _turn.dispose();
    super.dispose();
  }
}

class _RingPainter extends CustomPainter {
  const _RingPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final unit = size.shortestSide / 24;
    final center = size.center(Offset.zero);
    final radius = 9 * unit;
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.5 * unit
      ..strokeCap = StrokeCap.round
      ..color = color.withValues(alpha: color.a * .2);
    canvas.drawCircle(center, radius, paint);
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      -math.pi / 2,
      math.pi / 2,
      false,
      paint..color = color,
    );
  }

  @override
  bool shouldRepaint(_RingPainter oldDelegate) => color != oldDelegate.color;
}

/// Keeps the original button label's layout while replacing it with a spinner.
class KbBusyLabel extends StatelessWidget {
  const KbBusyLabel({
    super.key,
    required this.busy,
    required this.label,
    required this.busyLabel,
    this.style,
    this.leading,
  });

  final bool busy;
  final String label;
  final String busyLabel;
  final Widget? leading;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final text = Text(label, style: style);
    final content = leading == null
        ? text
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [leading!, const SizedBox(width: 6), text],
          );
    if (!busy) return content;
    return Stack(
      alignment: Alignment.center,
      children: [
        Visibility(
          visible: false,
          maintainState: true,
          maintainAnimation: true,
          maintainSize: true,
          child: content,
        ),
        KbSpinner(color: style?.color, label: busyLabel),
      ],
    );
  }
}

/// A local operation with a visible, accessible status.
class KbLoadingStatus extends StatelessWidget {
  const KbLoadingStatus(this.label, {super.key, this.style});
  final String label;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        KbSpinner(color: style?.color),
        const SizedBox(width: 6),
        Flexible(child: Text(label, style: style)),
      ],
    ),
  );
}
