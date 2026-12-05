import 'package:flutter/widgets.dart';

import 'kb_motion_tokens.dart';

/// Moves the current pure-Flutter view into place with a crisp Native arrival
/// (`200ms`, `Curves.easeOutCubic`, fade `0 -> 1` + `8px` upward glide) when
/// [destination] changes.
///
/// Set [enabled] to `false` whenever [child] hosts a native platform view
/// (`EditorView` / `AppKitView` / `AndroidViewSurface` / `WebViewWidget`) so
/// the platform view is NEVER wrapped in `Opacity`, `FadeTransition`,
/// `Transform`, or dynamic clips. A stable internal `GlobalKey` keeps [child]
/// mounted without remounting if [enabled] toggles.
class KbViewTransition extends StatefulWidget {
  const KbViewTransition({
    super.key,
    required this.destination,
    required this.child,
    this.enabled = true,
    this.duration = KbMotion.view,
    this.curve = KbMotion.easeOut,
    this.slideOffsetY = 8.0,
  });

  final Object? destination;
  final Widget child;
  final bool enabled;
  final Duration duration;
  final Curve curve;
  final double slideOffsetY;

  @override
  State<KbViewTransition> createState() => _KbViewTransitionState();
}

class _KbViewTransitionState extends State<KbViewTransition>
    with SingleTickerProviderStateMixin {
  final _childKey = GlobalKey();
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
    value: 1,
  )..addStatusListener(_handleStatus);
  late CurvedAnimation _curved = CurvedAnimation(
    parent: _controller,
    curve: widget.curve,
  );

  void _handleStatus(AnimationStatus status) {
    if (status == AnimationStatus.completed && mounted) {
      setState(() {});
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!widget.enabled || KbMotion.isReduced(context)) {
      _controller.value = 1;
    }
  }

  @override
  void didUpdateWidget(KbViewTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.duration != widget.duration) {
      _controller.duration = widget.duration;
    }
    if (oldWidget.curve != widget.curve) {
      _curved.dispose();
      _curved = CurvedAnimation(parent: _controller, curve: widget.curve);
    }
    if (!widget.enabled) {
      _controller.value = 1;
      return;
    }
    if (oldWidget.destination != widget.destination &&
        !KbMotion.isReduced(context)) {
      _controller.forward(from: 0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final keyedChild = KeyedSubtree(key: _childKey, child: widget.child);
    if (!widget.enabled || _controller.isCompleted) {
      return keyedChild;
    }
    return FadeTransition(
      opacity: _curved,
      child: AnimatedBuilder(
        animation: _curved,
        child: keyedChild,
        builder: (context, child) => Transform.translate(
          offset: Offset(0, widget.slideOffsetY * (1 - _curved.value)),
          child: child,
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

/// Preserves every child's `State` inside an [IndexedStack] while running a
/// finite Native arrival (`180ms` fade + `6px` upward glide) on the newly
/// activated child whenever [index] changes.
///
/// Pass any slot index that may host a platform view (`EditorView` /
/// `HtmlRuntimePreview` / `WebViewWidget`) in [unanimatedIndices]: those slots
/// are mounted directly with ZERO `FadeTransition`, `Opacity`, `Transform`, or
/// clip wrappers.
///
/// Set [sizeToActive] to `true` when placed inside an unbounded scrollable
/// (such as a `SingleChildScrollView`) so inactive offstage tabs collapse to
/// zero height instead of stretching scroll extent to the tallest tab.
class KbAnimatedIndexedStack extends StatefulWidget {
  const KbAnimatedIndexedStack({
    super.key,
    required this.index,
    required this.children,
    this.alignment = AlignmentDirectional.topStart,
    this.textDirection,
    this.sizing = StackFit.loose,
    this.duration = KbMotion.expand,
    this.curve = KbMotion.easeOut,
    this.slideOffsetY = 6.0,
    this.unanimatedIndices = const <int>{},
    this.sizeToActive = false,
  });

  final int index;
  final List<Widget> children;
  final AlignmentGeometry alignment;
  final TextDirection? textDirection;
  final StackFit sizing;
  final Duration duration;
  final Curve curve;
  final double slideOffsetY;
  final Set<int> unanimatedIndices;
  final bool sizeToActive;

  @override
  State<KbAnimatedIndexedStack> createState() => _KbAnimatedIndexedStackState();
}

class _KbAnimatedIndexedStackState extends State<KbAnimatedIndexedStack>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
    value: 1,
  );
  late CurvedAnimation _curved = CurvedAnimation(
    parent: _controller,
    curve: widget.curve,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) {
      _controller.value = 1;
    }
  }

  @override
  void didUpdateWidget(KbAnimatedIndexedStack oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.duration != widget.duration) {
      _controller.duration = widget.duration;
    }
    if (oldWidget.curve != widget.curve) {
      _curved.dispose();
      _curved = CurvedAnimation(parent: _controller, curve: widget.curve);
    }
    if (oldWidget.index != widget.index) {
      if (KbMotion.isReduced(context) ||
          widget.unanimatedIndices.contains(widget.index)) {
        _controller.value = 1;
      } else {
        _controller.forward(from: 0);
      }
    }
  }

  Widget _wrapSlot(int i, Widget child) {
    if (widget.unanimatedIndices.contains(i)) {
      return child;
    }
    final active = i == widget.index;
    return FadeTransition(
      opacity: active ? _curved : kAlwaysCompleteAnimation,
      child: AnimatedBuilder(
        animation: _curved,
        child: child,
        builder: (context, inner) {
          final dy = active ? widget.slideOffsetY * (1 - _curved.value) : 0.0;
          return Transform.translate(offset: Offset(0, dy), child: inner);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.sizeToActive) {
      return AnimatedSize(
        duration: KbMotion.resolve(context, widget.duration),
        curve: widget.curve,
        alignment: Alignment.topCenter,
        clipBehavior: Clip.hardEdge,
        child: Stack(
          alignment: widget.alignment,
          textDirection: widget.textDirection,
          fit: widget.sizing,
          children: <Widget>[
            for (var i = 0; i < widget.children.length; i++)
              Offstage(
                offstage: i != widget.index,
                child: _wrapSlot(i, widget.children[i]),
              ),
          ],
        ),
      );
    }

    return IndexedStack(
      index: widget.index,
      alignment: widget.alignment,
      textDirection: widget.textDirection,
      sizing: widget.sizing,
      children: <Widget>[
        for (var i = 0; i < widget.children.length; i++)
          _wrapSlot(i, widget.children[i]),
      ],
    );
  }

  @override
  void dispose() {
    _curved.dispose();
    _controller.dispose();
    super.dispose();
  }
}
