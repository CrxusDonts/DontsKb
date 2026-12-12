import 'package:flutter/widgets.dart';

import 'kb_motion_tokens.dart';

/// A zero-duration AnimatedSize may notify itself during layout. Bypass it
/// entirely and keep the content (including active text inputs) mounted.
class KbAnimatedSize extends StatefulWidget {
  const KbAnimatedSize({
    super.key,
    required this.duration,
    required this.curve,
    required this.alignment,
    required this.child,
  });

  final Duration duration;
  final Curve curve;
  final AlignmentGeometry alignment;
  final Widget child;

  @override
  State<KbAnimatedSize> createState() => _KbAnimatedSizeState();
}

class _KbAnimatedSizeState extends State<KbAnimatedSize> {
  final _slot = GlobalKey();

  @override
  Widget build(BuildContext context) {
    final content = KeyedSubtree(key: _slot, child: widget.child);
    if (KbMotion.resolve(context, widget.duration) == Duration.zero) {
      return content;
    }
    return AnimatedSize(
      duration: widget.duration,
      curve: widget.curve,
      alignment: widget.alignment,
      child: content,
    );
  }
}

/// Smooth Native disclosure reveal (`200ms`, `Curves.easeOutCubic`) combining
/// clipped height reveal (`Clip.hardEdge`), optional fade for pure-Flutter
/// bodies, and dynamic inner [AnimatedSize] growth while open.
///
/// When [maintainState] is `false` (default), [child] may be `null` when
/// [expanded] is `false`: the last non-null child is retained only during the
/// closing animation (with pointer, focus, and semantics immediately disabled)
/// and cleanly unmounted once the collapse settles.
class KbAnimatedDisclosure extends StatefulWidget {
  const KbAnimatedDisclosure({
    super.key,
    required this.expanded,
    required this.child,
    this.duration = KbMotion.view,
    this.curve = KbMotion.easeOut,
    this.alignment = Alignment.topCenter,
    this.fade = true,
    this.maintainState = false,
  });

  final bool expanded;
  final Widget? child;
  final Duration duration;
  final Curve curve;
  final AlignmentGeometry alignment;
  final bool fade;
  final bool maintainState;

  @override
  State<KbAnimatedDisclosure> createState() => _KbAnimatedDisclosureState();
}

class _KbAnimatedDisclosureState extends State<KbAnimatedDisclosure>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late CurvedAnimation _curved;
  Widget? _cachedChild;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: widget.duration,
      value: widget.expanded ? 1 : 0,
    )..addStatusListener(_handleStatus);
    _curved = CurvedAnimation(
      parent: _controller,
      curve: widget.curve,
      reverseCurve: Curves.easeInCubic,
    );
    if (widget.expanded || widget.maintainState) {
      _cachedChild = widget.child;
    }
  }

  void _handleStatus(AnimationStatus status) {
    if (status == AnimationStatus.dismissed &&
        !widget.expanded &&
        !widget.maintainState &&
        _cachedChild != null) {
      setState(() => _cachedChild = null);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) {
      _controller.value = widget.expanded ? 1 : 0;
      if (!widget.expanded && !widget.maintainState) {
        _cachedChild = null;
      }
    }
  }

  @override
  void didUpdateWidget(KbAnimatedDisclosure oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.duration != widget.duration) {
      _controller.duration = widget.duration;
    }
    if (oldWidget.curve != widget.curve) {
      _curved.dispose();
      _curved = CurvedAnimation(
        parent: _controller,
        curve: widget.curve,
        reverseCurve: Curves.easeInCubic,
      );
    }
    if (widget.expanded) {
      _cachedChild = widget.child;
    } else if (widget.child != null) {
      _cachedChild = widget.child;
    }
    if (oldWidget.expanded == widget.expanded) return;
    if (KbMotion.isReduced(context)) {
      _controller.value = widget.expanded ? 1 : 0;
      if (!widget.expanded && !widget.maintainState) {
        _cachedChild = null;
      }
    } else if (widget.expanded) {
      _controller.forward();
    } else {
      _controller.reverse();
    }
  }

  @override
  Widget build(BuildContext context) {
    final activeChild = widget.expanded
        ? (widget.child ?? _cachedChild)
        : _cachedChild;

    if (activeChild == null) {
      return const SizedBox.shrink();
    }
    if (!widget.expanded && _controller.isDismissed) {
      return widget.maintainState
          ? Offstage(offstage: true, child: activeChild)
          : const SizedBox.shrink();
    }

    Widget content = KbAnimatedSize(
      duration: widget.duration,
      curve: widget.curve,
      alignment: widget.alignment,
      child: activeChild,
    );

    if (widget.fade) {
      content = FadeTransition(opacity: _curved, child: content);
    }

    return IgnorePointer(
      ignoring: !widget.expanded,
      child: ExcludeSemantics(
        excluding: !widget.expanded,
        child: ExcludeFocus(
          excluding: !widget.expanded,
          child: ClipRect(
            clipBehavior: Clip.hardEdge,
            child: AnimatedBuilder(
              animation: _curved,
              child: content,
              builder: (context, child) => Align(
                alignment: widget.alignment,
                heightFactor: _curved.value.clamp(0.0, 1.0),
                child: child,
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    _controller.removeStatusListener(_handleStatus);
    _curved.dispose();
    _controller.dispose();
    super.dispose();
  }
}

/// Drives the visible fraction of a drawer, including reversals in flight.
class KbPanelTransition extends StatefulWidget {
  const KbPanelTransition({
    super.key,
    required this.open,
    required this.builder,
    this.child,
    this.onHidden,
  });

  final bool open;
  final ValueWidgetBuilder<double> builder;
  final Widget? child;
  final VoidCallback? onHidden;

  @override
  State<KbPanelTransition> createState() => _KbPanelTransitionState();
}

class _KbPanelTransitionState extends State<KbPanelTransition>
    with SingleTickerProviderStateMixin {
  late final _controller =
      AnimationController(
        vsync: this,
        value: widget.open ? 1 : 0,
        duration: KbMotion.panel,
      )..addStatusListener((status) {
        if (status == AnimationStatus.dismissed) _notifyHidden();
      });

  bool _dragging = false;
  double get progress => _controller.value;

  /// The finger takes over the current reveal, even during a return trip.
  void beginDrag(DragStartDetails _) {
    if (!widget.open) return;
    _dragging = true;
    _controller.stop();
  }

  void dragBy(double fraction) {
    if (_dragging && widget.open) _controller.value = progress + fraction;
  }

  void endDrag({VoidCallback? dismiss}) {
    if (!_dragging || !widget.open) return;
    _dragging = false;
    if (dismiss == null) {
      _settle();
      return;
    }
    dismiss();
    // The host can decline dismissal. Wait for its next build so a real
    // close never animates towards open, even for a single frame.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.open && !_dragging) _settle();
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  void _notifyHidden() {
    if (widget.open || widget.onHidden == null) return;
    // Reduced motion can finish the transition while the parent is building.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !widget.open && _controller.isDismissed) {
        widget.onHidden?.call();
      }
    });
  }

  /// With no explicit duration, the controller scales time to distance left.
  void _settle() {
    if (KbMotion.isReduced(context)) {
      _controller.value = widget.open ? 1 : 0;
    } else if (widget.open) {
      _controller.animateTo(1, curve: KbMotion.curve);
    } else {
      _controller.animateBack(0, curve: KbMotion.curve);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) _settle();
  }

  @override
  void didUpdateWidget(KbPanelTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.open == oldWidget.open) return;
    _dragging = false;
    if (!widget.open && _controller.isDismissed) _notifyHidden();
    _settle();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _controller,
    child: widget.child,
    builder: (context, child) =>
        widget.builder(context, _controller.value, child),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }
}

/// A drag surface inside [KbPanelTransition]. The surface and scrim follow
/// the same position during direct manipulation, cancellation and settling.
class KbPanelDragHandle extends StatelessWidget {
  const KbPanelDragHandle({
    super.key,
    required this.extent,
    required this.onDismiss,
    required this.child,
    this.direction = AxisDirection.down,
    this.dismissVelocity = 360,
    this.dismissDistance,
    this.onTap,
    this.behavior = HitTestBehavior.opaque,
  });

  final double extent;
  final VoidCallback onDismiss;
  final Widget child;
  final AxisDirection direction;
  final double dismissVelocity;
  final double? dismissDistance;
  final VoidCallback? onTap;
  final HitTestBehavior behavior;

  @override
  Widget build(BuildContext context) {
    final panel = context.findAncestorStateOfType<_KbPanelTransitionState>()!;
    final sign = axisDirectionIsReversed(direction) ? -1.0 : 1.0;
    final horizontal = axisDirectionToAxis(direction) == Axis.horizontal;
    void update(DragUpdateDetails details) {
      if (extent > 0) panel.dragBy(-sign * details.primaryDelta! / extent);
    }

    void end(DragEndDetails details) {
      final distance = extent * (1 - panel.progress);
      final threshold = dismissDistance ?? (extent * 0.18).clamp(72.0, 140.0);
      final dismiss =
          sign * (details.primaryVelocity ?? 0) > dismissVelocity ||
          distance >= threshold;
      panel.endDrag(dismiss: dismiss ? onDismiss : null);
    }

    // A recognizer can emit DragEnd for a cancelled, already accepted
    // pointer. Settle first so an interrupted swipe cannot dismiss the sheet.
    return Listener(
      onPointerCancel: (_) => panel.endDrag(),
      child: GestureDetector(
        behavior: behavior,
        onTap: onTap,
        onHorizontalDragStart: horizontal ? panel.beginDrag : null,
        onHorizontalDragUpdate: horizontal ? update : null,
        onHorizontalDragEnd: horizontal ? end : null,
        onHorizontalDragCancel: horizontal ? panel.endDrag : null,
        onVerticalDragStart: horizontal ? null : panel.beginDrag,
        onVerticalDragUpdate: horizontal ? null : update,
        onVerticalDragEnd: horizontal ? null : end,
        onVerticalDragCancel: horizontal ? null : panel.endDrag,
        child: child,
      ),
    );
  }
}

/// Smooth horizontal reveal (`300ms`, `KbMotion.curve`) for pure-Flutter right
/// floating cards (such as the Agent overview card), combining width reveal,
/// subtle slide (`14px`), and opacity fade. Retains the last non-null [child]
/// only during the closing animation and unmounts cleanly once dismissed.
class KbAnimatedSideCard extends StatefulWidget {
  const KbAnimatedSideCard({
    super.key,
    required this.open,
    required this.width,
    required this.child,
  });

  final bool open;
  final double width;
  final Widget? child;

  @override
  State<KbAnimatedSideCard> createState() => _KbAnimatedSideCardState();
}

class _KbAnimatedSideCardState extends State<KbAnimatedSideCard> {
  Widget? _cachedChild;

  @override
  void initState() {
    super.initState();
    if (widget.open) _cachedChild = widget.child;
  }

  @override
  void didUpdateWidget(KbAnimatedSideCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.open && widget.child != null) {
      _cachedChild = widget.child;
    }
  }

  @override
  Widget build(BuildContext context) {
    final activeChild = widget.open
        ? (widget.child ?? _cachedChild)
        : _cachedChild;
    return KbPanelTransition(
      open: widget.open && activeChild != null,
      onHidden: () {
        if (mounted && !widget.open && _cachedChild != null) {
          setState(() => _cachedChild = null);
        }
      },
      child: activeChild,
      builder: (context, progress, child) {
        if (child == null || progress <= 0.001) {
          return const SizedBox.shrink();
        }
        final t = progress.clamp(0.0, 1.0);
        return IgnorePointer(
          ignoring: !widget.open,
          child: ExcludeSemantics(
            excluding: !widget.open,
            child: ExcludeFocus(
              excluding: !widget.open,
              child: ClipRect(
                clipBehavior: Clip.hardEdge,
                child: SizedBox(
                  width: widget.width * t,
                  child: OverflowBox(
                    alignment: Alignment.topLeft,
                    minWidth: widget.width,
                    maxWidth: widget.width,
                    child: Opacity(
                      opacity: t,
                      child: Transform.translate(
                        offset: Offset((1 - t) * 14, 0),
                        child: child,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
