import 'dart:math' as math;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_animate/flutter_animate.dart';

/// Shared Native motion timings, spring-like easing curve, reduced-motion
/// lookup, and test-safe ambient animation control.
///
/// Guardrails:
/// - Never wrap an `AppKitView` (`WKWebView`) or `AndroidViewSurface` host in
///   opacity, scale, or dynamic clip animations.
/// - Always check [shouldAnimateAmbient] before starting repeating pulses or
///   shimmers so reduced motion and `flutter test`'s `pumpAndSettle()` stay
///   clean.
abstract final class KbMotion {
  /// Tactile press scale (`0.985` / `0.97`) on rows, cards, and capsule CTAs.
  static const Duration press = Duration(milliseconds: 100);

  /// Hover fades, subtle press feedback (`scale 0.97 + opacity 0.7`), rings.
  static const Duration fast = Duration(milliseconds: 110);

  /// Popovers, menus, tooltips, command palette, toasts, batch bar, hover tint.
  static const Duration overlay = Duration(milliseconds: 140);

  /// Context panel cross-fade (e.g. Capture Detail <-> Agent) and popovers in.
  static const Duration crossFade = Duration(milliseconds: 160);

  /// Inline form expansion and [KbAnimatedIndexedStack] tab arrival.
  static const Duration expand = Duration(milliseconds: 180);

  /// Pure-Flutter destination arrival, dialog enter, toast enter, disclosures.
  static const Duration view = Duration(milliseconds: 200);

  /// Sliding capsule thumb inside [KbSegmentedControl] and underline tabs.
  static const Duration segment = Duration(milliseconds: 220);

  /// Mobile floating bottom nav sliding capsule pill and modal sheet entrance.
  static const Duration navPill = Duration(milliseconds: 240);

  /// Segmented control thumb and mobile floating tab capsule transitions.
  static const Duration tab = Duration(milliseconds: 250);

  /// Glass panel entrance (8pt rise + fade), sidebar collapse/expand, sheets.
  static const Duration panel = Duration(milliseconds: 300);

  /// Hero figure count-up / numeric reveal transitions.
  static const Duration figure = Duration(milliseconds: 400);

  /// Matches CSS `--kb-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`.
  static const Curve curve = Cubic(0.22, 1.0, 0.36, 1.0);

  /// Crisp Native deceleration curve used for arrivals, disclosures, and pills.
  static const Curve easeOut = Curves.easeOutCubic;

  /// Crisp exit curve for dialogs, popovers, and toasts.
  static const Curve easeIn = Curves.easeIn;

  /// Default popover/menu entrance effects used by `ShadTheme` components.
  static const List<Effect<dynamic>> popoverEffects = <Effect<dynamic>>[
    FadeEffect(duration: crossFade, curve: easeOut),
    MoveEffect(
      begin: Offset(0, 4),
      end: Offset.zero,
      duration: crossFade,
      curve: easeOut,
    ),
    ScaleEffect(
      begin: Offset(0.96, 0.96),
      end: Offset(1, 1),
      duration: crossFade,
      curve: easeOut,
    ),
  ];

  /// Test-friendly hook to disable repeating ambient animations (breathing dots
  /// and skeleton pulses) so widget tests using `pumpAndSettle()` never hang.
  static bool disableContinuousAnimations = false;

  /// Returns whether system / MediaQuery animations are disabled.
  static bool isReduced(BuildContext context) {
    return MediaQuery.maybeDisableAnimationsOf(context) ?? false;
  }

  /// Returns whether continuous ambient animations (breathing dots, skeleton
  /// shimmer/pulse, now-marker glow) should run.
  static bool shouldAnimateAmbient(BuildContext context) {
    if (disableContinuousAnimations) return false;
    return !isReduced(context);
  }

  /// Resolves [duration] to [Duration.zero] when reduced motion is enabled.
  static Duration resolve(BuildContext context, Duration duration) {
    return isReduced(context) ? Duration.zero : duration;
  }

  static Duration pressOf(BuildContext context) => resolve(context, press);
  static Duration fastOf(BuildContext context) => resolve(context, fast);
  static Duration overlayOf(BuildContext context) => resolve(context, overlay);
  static Duration crossFadeOf(BuildContext context) =>
      resolve(context, crossFade);
  static Duration expandOf(BuildContext context) => resolve(context, expand);
  static Duration viewOf(BuildContext context) => resolve(context, view);
  static Duration segmentOf(BuildContext context) => resolve(context, segment);
  static Duration navPillOf(BuildContext context) => resolve(context, navPill);
  static Duration tabOf(BuildContext context) => resolve(context, tab);
  static Duration panelOf(BuildContext context) => resolve(context, panel);
  static Duration figureOf(BuildContext context) => resolve(context, figure);

  /// Declarative `flutter_animate` entrance for Native glass panels (8pt rise).
  static List<Effect<dynamic>> panelInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return const <Effect<dynamic>>[
      FadeEffect(duration: panel, curve: curve),
      MoveEffect(
        begin: Offset(0, 8),
        end: Offset.zero,
        duration: panel,
        curve: curve,
      ),
    ];
  }

  /// Declarative `flutter_animate` entrance for lightweight overlays/popovers.
  static List<Effect<dynamic>> overlayInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return popoverEffects;
  }

  /// Default modal dialog entrance effects (`0.96 -> 1.0`, `200ms` easeOut).
  static const List<Effect<dynamic>> defaultDialogInEffects = <Effect<dynamic>>[
    FadeEffect(duration: view, curve: easeOut),
    MoveEffect(
      begin: Offset(0, 6),
      end: Offset.zero,
      duration: view,
      curve: easeOut,
    ),
    ScaleEffect(
      begin: Offset(0.96, 0.96),
      end: Offset(1, 1),
      duration: view,
      curve: easeOut,
    ),
  ];

  /// Default modal dialog exit effects (`1.0 -> 0.96`, `140ms` easeIn).
  static const List<Effect<dynamic>> defaultDialogOutEffects =
      <Effect<dynamic>>[
        FadeEffect(begin: 1, end: 0, duration: overlay, curve: easeIn),
        ScaleEffect(
          begin: Offset(1, 1),
          end: Offset(0.96, 0.96),
          duration: overlay,
          curve: easeIn,
        ),
      ];

  /// Default floating toast entrance effects (`10px -> 0`, `200ms` easeOut).
  static const List<Effect<dynamic>> defaultToastInEffects = <Effect<dynamic>>[
    FadeEffect(duration: view, curve: easeOut),
    MoveEffect(
      begin: Offset(0, 10),
      end: Offset.zero,
      duration: view,
      curve: easeOut,
    ),
    ScaleEffect(
      begin: Offset(0.96, 0.96),
      end: Offset(1, 1),
      duration: view,
      curve: easeOut,
    ),
  ];

  /// Default floating toast exit effects (`140ms` easeIn).
  static const List<Effect<dynamic>> defaultToastOutEffects = <Effect<dynamic>>[
    FadeEffect(begin: 1, end: 0, duration: overlay, curve: easeIn),
    MoveEffect(
      begin: Offset.zero,
      end: Offset(0, 6),
      duration: overlay,
      curve: easeIn,
    ),
  ];

  /// Declarative `flutter_animate` entrance for modal dialogs (`0.96 -> 1.0`).
  static List<Effect<dynamic>> dialogInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return defaultDialogInEffects;
  }

  /// Declarative `flutter_animate` exit for modal dialogs.
  static List<Effect<dynamic>> dialogOutEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return defaultDialogOutEffects;
  }

  /// Declarative `flutter_animate` entrance for floating toasts (`10px -> 0`).
  static List<Effect<dynamic>> toastInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return defaultToastInEffects;
  }

  /// Declarative `flutter_animate` exit for floating toasts.
  static List<Effect<dynamic>> toastOutEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return defaultToastOutEffects;
  }
}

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

/// Synchronously measures variable-width (or equal-width when [expand] is true)
/// peer items and glides a single [thumb] indicator smoothly across selections
/// with zero post-frame measurement jump.
///
/// When [thumbHeight] is `null`, [thumb] fills the active item's full bounds
/// (capsule pill for [KbSegmentedControl] and [WorkspaceMobileBottomNav]).
/// When [thumbHeight] is set (e.g. `2.0`), [thumb] aligns along the bottom edge
/// of the active item (sliding underline tab indicator).
class KbSlidingTrack extends StatefulWidget {
  const KbSlidingTrack({
    super.key,
    required this.selectedIndex,
    required this.thumb,
    required this.children,
    this.expand = false,
    this.spacing = 0.0,
    this.duration = KbMotion.segment,
    this.curve = KbMotion.curve,
    this.thumbHeight,
    this.thumbHorizontalInset = 0.0,
  });

  final int selectedIndex;
  final Widget thumb;
  final List<Widget> children;
  final bool expand;
  final double spacing;
  final Duration duration;
  final Curve curve;
  final double? thumbHeight;
  final double thumbHorizontalInset;

  @override
  State<KbSlidingTrack> createState() => _KbSlidingTrackState();
}

class _KbSlidingTrackState extends State<KbSlidingTrack>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: widget.duration,
    value: 1,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (KbMotion.isReduced(context)) {
      _controller.value = 1;
    }
  }

  @override
  void didUpdateWidget(KbSlidingTrack oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.duration != widget.duration) {
      _controller.duration = widget.duration;
    }
    final changed = oldWidget.selectedIndex != widget.selectedIndex;
    final bothValid =
        oldWidget.selectedIndex >= 0 &&
        oldWidget.selectedIndex < oldWidget.children.length &&
        widget.selectedIndex >= 0 &&
        widget.selectedIndex < widget.children.length;
    if (changed) {
      if (bothValid && !KbMotion.isReduced(context)) {
        _controller.forward(from: 0);
      } else {
        _controller.value = 1;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final textDirection = Directionality.maybeOf(context) ?? TextDirection.ltr;
    return _KbSlidingTrackRenderWidget(
      selectedIndex: widget.selectedIndex,
      expand: widget.expand,
      spacing: widget.spacing,
      animation: _controller,
      curve: widget.curve,
      textDirection: textDirection,
      thumbHeight: widget.thumbHeight,
      thumbHorizontalInset: widget.thumbHorizontalInset,
      children: <Widget>[widget.thumb, ...widget.children],
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }
}

class _KbSlidingTrackParentData extends ContainerBoxParentData<RenderBox> {}

class _KbSlidingTrackRenderWidget extends MultiChildRenderObjectWidget {
  const _KbSlidingTrackRenderWidget({
    required this.selectedIndex,
    required this.expand,
    required this.spacing,
    required this.animation,
    required this.curve,
    required this.textDirection,
    required this.thumbHeight,
    required this.thumbHorizontalInset,
    required super.children,
  });

  final int selectedIndex;
  final bool expand;
  final double spacing;
  final Animation<double> animation;
  final Curve curve;
  final TextDirection textDirection;
  final double? thumbHeight;
  final double thumbHorizontalInset;

  @override
  _RenderKbSlidingTrack createRenderObject(BuildContext context) =>
      _RenderKbSlidingTrack(
        selectedIndex,
        expand,
        spacing,
        animation,
        curve,
        textDirection,
        thumbHeight,
        thumbHorizontalInset,
      );

  @override
  void updateRenderObject(
    BuildContext context,
    _RenderKbSlidingTrack renderObject,
  ) {
    renderObject
      ..selectedIndex = selectedIndex
      ..expand = expand
      ..spacing = spacing
      ..animation = animation
      ..curve = curve
      ..textDirection = textDirection
      ..thumbHeight = thumbHeight
      ..thumbHorizontalInset = thumbHorizontalInset;
  }
}

class _RenderKbSlidingTrack extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _KbSlidingTrackParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _KbSlidingTrackParentData> {
  _RenderKbSlidingTrack(
    this._selectedIndex,
    this._expand,
    this._spacing,
    this._animation,
    this._curve,
    this._textDirection,
    this._thumbHeight,
    this._thumbHorizontalInset,
  );

  int _selectedIndex;
  bool _expand;
  double _spacing;
  Animation<double> _animation;
  Curve _curve;
  TextDirection _textDirection;
  double? _thumbHeight;
  double _thumbHorizontalInset;

  Rect? _currentThumbRect;
  Rect? _fromRect;

  set selectedIndex(int value) {
    if (_selectedIndex == value) return;
    final previous = _selectedIndex;
    _selectedIndex = value;
    if (previous >= 0 && value >= 0 && _currentThumbRect != null) {
      _fromRect = _currentThumbRect;
    } else {
      _fromRect = null;
    }
    markNeedsLayout();
  }

  set expand(bool value) {
    if (_expand == value) return;
    _expand = value;
    markNeedsLayout();
  }

  set spacing(double value) {
    if (_spacing == value) return;
    _spacing = value;
    markNeedsLayout();
  }

  set animation(Animation<double> value) {
    if (_animation == value) return;
    if (attached) _animation.removeListener(_onAnimationTick);
    _animation = value;
    if (attached) _animation.addListener(_onAnimationTick);
    markNeedsLayout();
  }

  set curve(Curve value) {
    if (_curve == value) return;
    _curve = value;
    markNeedsLayout();
  }

  set textDirection(TextDirection value) {
    if (_textDirection == value) return;
    _textDirection = value;
    markNeedsLayout();
  }

  set thumbHeight(double? value) {
    if (_thumbHeight == value) return;
    _thumbHeight = value;
    markNeedsLayout();
  }

  set thumbHorizontalInset(double value) {
    if (_thumbHorizontalInset == value) return;
    _thumbHorizontalInset = value;
    markNeedsLayout();
  }

  void _onAnimationTick() {
    markNeedsLayout();
  }

  @override
  void attach(PipelineOwner owner) {
    super.attach(owner);
    _animation.addListener(_onAnimationTick);
  }

  @override
  void detach() {
    _animation.removeListener(_onAnimationTick);
    super.detach();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _KbSlidingTrackParentData) {
      child.parentData = _KbSlidingTrackParentData();
    }
  }

  List<RenderBox> _items() {
    final result = <RenderBox>[];
    var child = firstChild;
    if (child == null) return result;
    child = childAfter(child); // skip child 0 (thumb)
    while (child != null) {
      result.add(child);
      child = childAfter(child);
    }
    return result;
  }

  Rect _resolveThumbRect(Rect itemRect) {
    if (_thumbHeight case final h?) {
      final height = h.clamp(0.0, itemRect.height);
      final inset = _thumbHorizontalInset.clamp(0.0, itemRect.width / 2);
      return Rect.fromLTWH(
        itemRect.left + inset,
        itemRect.bottom - height,
        math.max(0.0, itemRect.width - inset * 2),
        height,
      );
    }
    return itemRect;
  }

  @override
  double computeMinIntrinsicWidth(double height) {
    final items = _items();
    if (items.isEmpty) return 0;
    final totalGap = _spacing * math.max(0, items.length - 1);
    if (_expand) {
      var maxItem = 0.0;
      for (final item in items) {
        maxItem = math.max(maxItem, item.getMinIntrinsicWidth(height));
      }
      return maxItem * items.length + totalGap;
    }
    var sum = totalGap;
    for (final item in items) {
      sum += item.getMinIntrinsicWidth(height);
    }
    return sum;
  }

  @override
  double computeMaxIntrinsicWidth(double height) {
    final items = _items();
    if (items.isEmpty) return 0;
    final totalGap = _spacing * math.max(0, items.length - 1);
    if (_expand) {
      var maxItem = 0.0;
      for (final item in items) {
        maxItem = math.max(maxItem, item.getMaxIntrinsicWidth(height));
      }
      return maxItem * items.length + totalGap;
    }
    var sum = totalGap;
    for (final item in items) {
      sum += item.getMaxIntrinsicWidth(height);
    }
    return sum;
  }

  @override
  double computeMinIntrinsicHeight(double width) {
    final items = _items();
    var maxH = 0.0;
    for (final item in items) {
      maxH = math.max(maxH, item.getMinIntrinsicHeight(width));
    }
    return maxH;
  }

  @override
  double computeMaxIntrinsicHeight(double width) {
    final items = _items();
    var maxH = 0.0;
    for (final item in items) {
      maxH = math.max(maxH, item.getMaxIntrinsicHeight(width));
    }
    return maxH;
  }

  @override
  double? computeDistanceToActualBaseline(TextBaseline baseline) {
    var child = firstChild;
    if (child == null) return null;
    child = childAfter(child);
    double? result;
    while (child != null) {
      final value = child.getDistanceToActualBaseline(baseline);
      if (value != null) {
        final offset = (child.parentData! as _KbSlidingTrackParentData).offset;
        final candidate = value + offset.dy;
        result = result == null ? candidate : math.min(result, candidate);
      }
      child = childAfter(child);
    }
    return result;
  }

  @override
  void performLayout() {
    final thumb = firstChild;
    if (thumb == null) {
      size = constraints.smallest;
      return;
    }
    final items = _items();
    if (items.isEmpty) {
      thumb.layout(BoxConstraints.tight(Size.zero));
      (thumb.parentData! as _KbSlidingTrackParentData).offset = Offset.zero;
      _currentThumbRect = null;
      _fromRect = null;
      size = constraints.smallest;
      return;
    }

    final totalGap = _spacing * math.max(0, items.length - 1);
    final hasBoundedWidth = constraints.hasBoundedWidth;
    final minH = constraints.minHeight;
    final maxH = constraints.maxHeight;
    double finalWidth;
    double contentHeight = minH;

    if (_expand && hasBoundedWidth) {
      final avail = math.max(0.0, constraints.maxWidth - totalGap);
      final itemWidth = avail / items.length;
      final itemConstraints = BoxConstraints(
        minWidth: itemWidth,
        maxWidth: itemWidth,
        minHeight: minH,
        maxHeight: maxH,
      );
      for (final item in items) {
        item.layout(itemConstraints, parentUsesSize: true);
        contentHeight = math.max(contentHeight, item.size.height);
      }
      contentHeight = constraints.constrainHeight(contentHeight);
      for (final item in items) {
        if ((item.size.height - contentHeight).abs() > 0.01) {
          item.layout(
            BoxConstraints.tightFor(width: itemWidth, height: contentHeight),
            parentUsesSize: true,
          );
        }
      }
      finalWidth = constraints.constrainWidth(constraints.maxWidth);
    } else {
      final itemMaxW = hasBoundedWidth
          ? math.max(0.0, constraints.maxWidth - totalGap)
          : double.infinity;
      final loose = BoxConstraints(
        minWidth: 0,
        maxWidth: itemMaxW,
        minHeight: minH,
        maxHeight: maxH,
      );
      var sumWidth = 0.0;
      for (final item in items) {
        item.layout(loose, parentUsesSize: true);
        sumWidth += item.size.width;
      }
      if (hasBoundedWidth && sumWidth + totalGap > constraints.maxWidth) {
        final avail = math.max(0.0, constraints.maxWidth - totalGap);
        final scale = sumWidth > 0 ? avail / sumWidth : 0.0;
        sumWidth = 0.0;
        for (final item in items) {
          final maxW = (item.size.width * scale).clamp(0.0, avail);
          item.layout(
            BoxConstraints(
              minWidth: 0,
              maxWidth: maxW,
              minHeight: minH,
              maxHeight: maxH,
            ),
            parentUsesSize: true,
          );
          sumWidth += item.size.width;
        }
      }
      for (final item in items) {
        contentHeight = math.max(contentHeight, item.size.height);
      }
      contentHeight = constraints.constrainHeight(contentHeight);
      for (final item in items) {
        if ((item.size.height - contentHeight).abs() > 0.01) {
          item.layout(
            BoxConstraints.tightFor(
              width: item.size.width,
              height: contentHeight,
            ),
            parentUsesSize: true,
          );
        }
      }
      finalWidth = constraints.constrainWidth(sumWidth + totalGap);
    }

    final itemRects = List<Rect>.filled(items.length, Rect.zero);
    var x = _textDirection == TextDirection.rtl ? finalWidth : 0.0;
    for (var i = 0; i < items.length; i++) {
      final item = items[i];
      if (_textDirection == TextDirection.rtl) {
        x -= item.size.width;
      }
      (item.parentData! as _KbSlidingTrackParentData).offset = Offset(
        x,
        (contentHeight - item.size.height) / 2,
      );
      itemRects[i] = Rect.fromLTWH(x, 0, item.size.width, contentHeight);
      if (_textDirection == TextDirection.rtl) {
        x -= _spacing;
      } else {
        x += item.size.width + _spacing;
      }
    }

    if (_selectedIndex < 0 || _selectedIndex >= items.length) {
      _currentThumbRect = null;
      _fromRect = null;
      thumb.layout(BoxConstraints.tight(Size.zero));
      (thumb.parentData! as _KbSlidingTrackParentData).offset = Offset.zero;
    } else {
      final target = _resolveThumbRect(itemRects[_selectedIndex]);
      final Rect resolved;
      if (_fromRect != null && _animation.value < 1.0) {
        final t = _curve.transform(_animation.value.clamp(0.0, 1.0));
        resolved = Rect.lerp(_fromRect!, target, t)!;
      } else {
        resolved = target;
        _fromRect = null;
      }
      _currentThumbRect = resolved;
      thumb.layout(BoxConstraints.tight(resolved.size));
      (thumb.parentData! as _KbSlidingTrackParentData).offset =
          resolved.topLeft;
    }

    size = Size(finalWidth, contentHeight);
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final thumb = firstChild;
    if (thumb == null) return;
    if (_currentThumbRect != null && !_currentThumbRect!.isEmpty) {
      final thumbData = thumb.parentData! as _KbSlidingTrackParentData;
      context.paintChild(thumb, offset + thumbData.offset);
    }
    var child = childAfter(thumb);
    while (child != null) {
      final childData = child.parentData! as _KbSlidingTrackParentData;
      context.paintChild(child, offset + childData.offset);
      child = childAfter(child);
    }
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    final thumb = firstChild;
    if (thumb == null) return false;
    var child = lastChild;
    while (child != null && !identical(child, thumb)) {
      final childData = child.parentData! as _KbSlidingTrackParentData;
      final isHit = result.addWithPaintOffset(
        offset: childData.offset,
        position: position,
        hitTest: (BoxHitTestResult result, Offset transformed) {
          return child!.hitTest(result, position: transformed);
        },
      );
      if (isHit) return true;
      child = childBefore(child);
    }
    return false;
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
