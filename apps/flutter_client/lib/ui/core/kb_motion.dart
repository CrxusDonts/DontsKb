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
