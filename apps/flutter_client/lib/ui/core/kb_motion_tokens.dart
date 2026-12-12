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

  /// Subtle in-place destination change; tabs and ordinary pages share it.
  static const Duration navigation = Duration(milliseconds: 140);

  /// Context panel cross-fade (e.g. Capture Detail <-> Agent) and popovers in.
  static const Duration crossFade = Duration(milliseconds: 160);

  /// Inline form expansion.
  static const Duration expand = Duration(milliseconds: 180);

  /// Dialog enter, toast enter, disclosures.
  static const Duration view = Duration(milliseconds: 200);

  /// Sliding capsule thumb inside `KbSegmentedControl` and underline tabs.
  static const Duration segment = Duration(milliseconds: 220);

  /// Mobile floating bottom nav sliding capsule pill and modal sheet entrance.
  static const Duration navPill = Duration(milliseconds: 240);

  /// Segmented control thumb and mobile floating tab capsule transitions.
  static const Duration tab = Duration(milliseconds: 250);

  /// Glass panel entrance (8pt rise + fade), sidebar collapse/expand, sheets.
  static const Duration panel = Duration(milliseconds: 300);

  /// Travel between a tapped card or image and its expanded surface.
  static const Duration sharedElement = Duration(milliseconds: 400);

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
