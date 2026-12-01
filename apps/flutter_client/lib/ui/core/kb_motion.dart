import 'package:flutter/widgets.dart';
import 'package:flutter_animate/flutter_animate.dart';

/// Shared Warm Editorial motion timings, easing curve, reduced-motion lookup,
/// and test-safe ambient animation control.
///
/// Guardrails:
/// - Never wrap an `AppKitView` (`WKWebView`) host in opacity/scale/clip
///   animations.
/// - Always check [shouldAnimateAmbient] before starting repeating pulses or
///   shimmers so reduced motion and `flutter test`'s `pumpAndSettle()` stay
///   clean.
abstract final class KbMotion {
  /// Hover fades, subtle press feedback, inline action visibility, rings.
  static const Duration fast = Duration(milliseconds: 110);

  /// Popovers, menus, tooltips, command palette, toasts, batch bar.
  static const Duration overlay = Duration(milliseconds: 140);

  /// Context panel cross-fade (e.g. Capture Detail <-> Agent).
  static const Duration crossFade = Duration(milliseconds: 160);

  /// Inline form expansion (e.g. Capture notes editor).
  static const Duration expand = Duration(milliseconds: 180);

  /// Sidebar collapse/expand, right sheet, hero->docked transitions.
  static const Duration panel = Duration(milliseconds: 220);

  /// Matches CSS `--kb-ease-out: cubic-bezier(0.2, 0.8, 0.2, 1)`.
  static const Curve curve = Cubic(0.2, 0.8, 0.2, 1.0);

  /// Test-friendly hook to disable repeating ambient animations (breathing dots
  /// and skeleton pulses) so widget tests using `pumpAndSettle()` never hang.
  static bool disableContinuousAnimations = false;

  /// Returns whether system / MediaQuery animations are disabled.
  static bool isReduced(BuildContext context) {
    return MediaQuery.maybeDisableAnimationsOf(context) ?? false;
  }

  /// Returns whether continuous ambient animations (breathing dots, skeleton
  /// shimmer/pulse) should run.
  static bool shouldAnimateAmbient(BuildContext context) {
    if (disableContinuousAnimations) return false;
    return !isReduced(context);
  }

  /// Resolves [duration] to [Duration.zero] when reduced motion is enabled.
  static Duration resolve(BuildContext context, Duration duration) {
    return isReduced(context) ? Duration.zero : duration;
  }

  static Duration fastOf(BuildContext context) => resolve(context, fast);
  static Duration overlayOf(BuildContext context) => resolve(context, overlay);
  static Duration crossFadeOf(BuildContext context) =>
      resolve(context, crossFade);
  static Duration expandOf(BuildContext context) => resolve(context, expand);
  static Duration panelOf(BuildContext context) => resolve(context, panel);

  /// Declarative `flutter_animate` entrance for lightweight overlays/popovers.
  static List<Effect<dynamic>> overlayInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return const <Effect<dynamic>>[
      FadeEffect(duration: overlay, curve: curve),
      MoveEffect(
        begin: Offset(0, 4),
        end: Offset.zero,
        duration: overlay,
        curve: curve,
      ),
      ScaleEffect(
        begin: Offset(0.985, 0.985),
        end: Offset(1, 1),
        duration: overlay,
        curve: curve,
      ),
    ];
  }

  /// Declarative `flutter_animate` entrance for modal dialogs.
  static List<Effect<dynamic>> dialogInEffects(BuildContext context) {
    if (isReduced(context)) return const <Effect<dynamic>>[];
    return const <Effect<dynamic>>[
      FadeEffect(duration: overlay, curve: curve),
      MoveEffect(
        begin: Offset(0, 6),
        end: Offset.zero,
        duration: overlay,
        curve: curve,
      ),
      ScaleEffect(
        begin: Offset(0.975, 0.975),
        end: Offset(1, 1),
        duration: overlay,
        curve: curve,
      ),
    ];
  }
}

/// Moves the current view into place when the user changes destination.
/// Keeps a single live child so editors, platform views and focused controls
/// keep their identity on rebuilds and there is no outgoing hit target.
class KbViewTransition extends StatefulWidget {
  const KbViewTransition({
    super.key,
    required this.destination,
    required this.child,
  });

  final Object? destination;
  final Widget child;

  @override
  State<KbViewTransition> createState() => _KbViewTransitionState();
}

class _KbViewTransitionState extends State<KbViewTransition>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: KbMotion.crossFade,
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
  void didUpdateWidget(KbViewTransition oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.destination != widget.destination &&
        !KbMotion.isReduced(context)) {
      _controller.forward(from: 0);
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _controller,
    child: widget.child,
    builder: (context, child) => Transform.translate(
      offset: Offset(0, 12 * (1 - KbMotion.curve.transform(_controller.value))),
      child: child,
    ),
  );

  @override
  void dispose() {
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
  late final _controller = AnimationController(
    vsync: this,
    value: widget.open ? 1 : 0,
  );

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
