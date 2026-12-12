import 'package:flutter/widgets.dart';

import 'kb_disclosure_transitions.dart' show KbAnimatedSize;
import 'kb_motion_tokens.dart';

// Keep content readable from the first frame, including during rapid navigation.
Widget _arrivingView(Animation<double> progress, Widget child) =>
    FadeTransition(
      opacity: progress.drive(Tween<double>(begin: 0.9, end: 1)),
      child: child,
    );

/// Gently reveals the current pure-Flutter view when [destination] changes.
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
    this.duration = KbMotion.navigation,
    this.curve = KbMotion.easeOut,
  });

  final Object? destination;
  final Widget child;
  final bool enabled;
  final Duration duration;
  final Curve curve;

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
        !_controller.isAnimating &&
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
    return _arrivingView(_curved, keyedChild);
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
/// short in-place fade on the newly activated child when [index] changes.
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
    this.duration = KbMotion.navigation,
    this.curve = KbMotion.easeOut,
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
      } else if (!_controller.isAnimating) {
        _controller.forward(from: 0);
      }
    }
  }

  Widget _wrapSlot(int i, Widget child) {
    final active = i == widget.index;
    return TickerMode(
      enabled: active,
      child: ExcludeFocus(
        excluding: !active,
        child: widget.unanimatedIndices.contains(i)
            ? child
            : _arrivingView(active ? _curved : kAlwaysCompleteAnimation, child),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.sizeToActive) {
      return KbAnimatedSize(
        duration: widget.duration,
        curve: widget.curve,
        alignment: Alignment.topCenter,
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
