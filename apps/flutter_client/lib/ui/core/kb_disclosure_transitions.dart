import 'package:flutter/widgets.dart';

import 'kb_motion_tokens.dart';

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
    final reduced = KbMotion.isReduced(context);

    if (activeChild == null) {
      return const SizedBox.shrink();
    }
    if (!widget.expanded && _controller.isDismissed) {
      return widget.maintainState
          ? Offstage(offstage: true, child: activeChild)
          : const SizedBox.shrink();
    }

    Widget content = AnimatedSize(
      duration: reduced ? Duration.zero : widget.duration,
      curve: widget.curve,
      alignment: widget.alignment,
      clipBehavior: Clip.hardEdge,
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
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this, value: widget.open ? 1 : 0);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) _controller.value = widget.open ? 1 : 0;
  }

  @override
  void didUpdateWidget(KbPanelTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.open == oldWidget.open) return;
    final target = widget.open ? 1.0 : 0.0;
    _controller
        .animateTo(
          target,
          duration: KbMotion.panelOf(context),
          curve: KbMotion.curve,
        )
        .whenCompleteOrCancel(() {
          if (mounted && !widget.open && _controller.value == 0) {
            widget.onHidden?.call();
          }
        });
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
