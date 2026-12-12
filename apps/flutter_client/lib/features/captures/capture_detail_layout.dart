import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../../ui/core/ui_core.dart';

/// Keeps the inbox mounted underneath the single-pane reader. Desktop reserves
/// space for a separate panel, with stable masonry columns during the slide.
class CaptureDetailLayout extends StatefulWidget {
  const CaptureDetailLayout({
    super.key,
    required this.narrow,
    required this.detailWidth,
    required this.size,
    required this.inbox,
    required this.detailId,
    required this.detail,
  });

  final bool narrow;
  final double detailWidth;
  final Size size;
  final Widget inbox;
  final String? detailId;
  final Widget? detail;

  static void rememberCard(GlobalKey surface, String id) {
    final layout = surface.currentContext
        ?.findAncestorStateOfType<_CaptureDetailLayoutState>();
    if (layout != null && layout.widget.narrow) {
      layout._source = (key: surface, id: id);
    }
  }

  @override
  State<CaptureDetailLayout> createState() => _CaptureDetailLayoutState();
}

class _CaptureDetailLayoutState extends State<CaptureDetailLayout>
    with SingleTickerProviderStateMixin {
  late final _reveal = AnimationController(
    vsync: this,
    value: widget.detail == null ? 0 : 1,
  )..addStatusListener(_onStatus);
  Widget? _closingDetail;
  ({GlobalKey key, String id})? _source;
  Rect? _origin;
  double? _holdGeometry;

  void _onStatus(AnimationStatus status) {
    if (status == AnimationStatus.dismissed && _closingDetail != null) {
      setState(_reset);
    }
  }

  void _reset() {
    _source = null;
    _origin = null;
    _holdGeometry = null;
    _closingDetail = null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) {
      _reset();
      _reveal.value = widget.detail == null ? 0 : 1;
    }
  }

  @override
  void didUpdateWidget(covariant CaptureDetailLayout oldWidget) {
    super.didUpdateWidget(oldWidget);
    final open = widget.detail != null;
    if (widget.narrow != oldWidget.narrow || KbMotion.isReduced(context)) {
      _reset();
      _reveal.value = open ? 1 : 0;
      return;
    }
    if (open && widget.detailId != _source?.id) _source = null;
    if (open == (oldWidget.detail != null)) return;

    _closingDetail = open ? null : oldWidget.detail;
    if (!open && _reveal.isDismissed) {
      _reset();
      return;
    }
    if (widget.narrow) {
      // Never recalculate the path on an in-flight reversal. After a card
      // turn, fade in place instead of sending the reader to the wrong card.
      if (!_reveal.isAnimating) {
        _holdGeometry = null;
        final source = _source;
        _origin = source == null ? null : _visibleBounds(source.key);
      } else if (_source == null && !open) {
        _holdGeometry = _reveal.value;
      }
    }
    _reveal.duration = !widget.narrow
        ? KbMotion.panel
        : _origin == null
        ? KbMotion.crossFade
        : KbMotion.sharedElement;
    if (open) {
      _reveal.animateTo(1, curve: KbMotion.curve);
    } else {
      _reveal.animateBack(0, curve: KbMotion.curve);
    }
  }

  /// Measure in the destination's coordinates and exclude cached, scrolled-out
  /// cards. Remeasure on return because a refresh may have moved the source.
  Rect? _visibleBounds(GlobalKey key) {
    final destination = context.findRenderObject();
    final box = key.currentContext?.findRenderObject();
    if (box is! RenderBox ||
        !box.attached ||
        !box.hasSize ||
        destination is! RenderBox ||
        !destination.attached ||
        !destination.hasSize) {
      return null;
    }
    Rect bounds(RenderBox object) => MatrixUtils.transformRect(
      object.getTransformTo(destination),
      Offset.zero & object.size,
    );
    var rect = bounds(box).intersect(Offset.zero & destination.size);
    if (RenderAbstractViewport.maybeOf(box) case final RenderBox viewport) {
      rect = rect.intersect(bounds(viewport));
    }
    return rect.isEmpty || !rect.isFinite ? null : rect;
  }

  @override
  void dispose() {
    _reveal.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final open = widget.detail != null;
    final detail = widget.detail ?? _closingDetail;
    final coverInbox = widget.narrow && open;
    final extent = widget.detailWidth + 12;
    final inbox = _interactive(enabled: !coverInbox, child: widget.inbox);
    final surface = detail == null
        ? null
        : _interactive(enabled: open, child: detail);
    return AnimatedBuilder(
      animation: _reveal,
      builder: (context, _) {
        return Stack(
          children: [
            Positioned.fill(
              // Lay out the grid once. Its line breaks stay fixed while the panel slides.
              right: !widget.narrow && open ? extent : 0,
              child: Visibility(
                visible: !(coverInbox && _reveal.isCompleted),
                maintainState: true,
                child: inbox,
              ),
            ),
            if (surface != null)
              if (widget.narrow)
                _singlePane(surface)
              else
                Positioned(
                  top: 0,
                  bottom: 0,
                  right: extent * (_reveal.value - 1),
                  width: extent,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(4, 12, 12, 12),
                    child: KbGlassPanel.reading(
                      radius: kb.radiusPanel,
                      shadows: kb.shadowGlass,
                      child: surface,
                    ),
                  ),
                ),
          ],
        );
      },
    );
  }

  Widget _singlePane(Widget reader) {
    final size = widget.size;
    final target = Offset.zero & size;
    final t = _reveal.value;
    final progress = _origin == null ? 1.0 : t.clamp(_holdGeometry ?? 0.0, 1.0);
    final bounds = Rect.lerp(_origin ?? target, target, progress)!;
    return Positioned.fromRect(
      rect: bounds,
      child: Opacity(
        opacity: _origin == null ? t : (t / 0.65).clamp(0.0, 1.0),
        child: KbGlassPanel.reading(
          key: const ValueKey('capture-detail-surface'),
          radius: context.kb.radiusPanel * (1 - progress),
          showShadow: false,
          solid: true,
          // Only the outer shape changes. The single live Flutter reader
          // keeps its line breaks, text controllers and focus throughout.
          child: OverflowBox(
            alignment: Alignment.topCenter,
            minWidth: size.width,
            maxWidth: size.width,
            minHeight: size.height,
            maxHeight: size.height,
            child: reader,
          ),
        ),
      ),
    );
  }

  Widget _interactive({required bool enabled, required Widget child}) =>
      ExcludeSemantics(
        excluding: !enabled,
        child: ExcludeFocus(
          excluding: !enabled,
          child: AbsorbPointer(absorbing: !enabled, child: child),
        ),
      );
}

/// Replace the reader immediately so its inputs, focus nodes and actions never
/// coexist with those of the new card. Keep the header outside the transition.
class CaptureCardTransition extends StatefulWidget {
  const CaptureCardTransition({
    super.key,
    required this.id,
    required this.index,
    required this.child,
  });

  final String id;
  final int index;
  final Widget child;

  @override
  State<CaptureCardTransition> createState() => _CaptureCardTransitionState();
}

class _CaptureCardTransitionState extends State<CaptureCardTransition>
    with SingleTickerProviderStateMixin {
  late final _turn = AnimationController(
    vsync: this,
    duration: KbMotion.crossFade,
    value: 1,
  );
  late final _progress = _turn.drive(CurveTween(curve: KbMotion.curve));
  bool _backwards = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) _turn.value = 1;
  }

  @override
  void didUpdateWidget(covariant CaptureCardTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.id == oldWidget.id) return;
    // Keep the existing position and opacity through a burst of J/K presses.
    if (_turn.isAnimating) return;
    _backwards = widget.index >= 0 && widget.index < oldWidget.index;
    if (KbMotion.isReduced(context)) {
      _turn.value = 1;
    } else {
      _turn.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _turn.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ClipRect(
    child: FadeTransition(
      opacity: _progress.drive(Tween<double>(begin: 0.68, end: 1)),
      child: SlideTransition(
        position: _progress.drive(
          Tween(begin: Offset(_backwards ? -0.02 : 0.02, 0), end: Offset.zero),
        ),
        child: KeyedSubtree(key: ValueKey(widget.id), child: widget.child),
      ),
    ),
  );
}
