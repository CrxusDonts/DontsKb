import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Height of the unified Native workspace top bar / macOS titlebar strip.
const double kMacTitlebarHeight = 46.0;

/// Safe leading horizontal inset that clears macOS traffic-light window buttons
/// (close, minimize, zoom) when the window is not in full-screen mode.
const double kMacTrafficLightInset = 76.0;

/// Safe top vertical clearance below macOS traffic-light window buttons when a
/// floating left-edge surface (such as the workspace sidebar) sits below the
/// transparent titlebar in windowed mode.
const double kMacTrafficLightTopClearance = 36.0;

/// Thin Dart bridge to the native macOS `dontskb/window` method channel.
///
/// Tracks full-screen state via [isFullScreen] so chrome layouts can collapse
/// traffic-light insets cleanly in full-screen mode, and exposes [startDrag]
/// and [toggleZoom] for custom titlebar drag regions. All native channel calls
/// fail softly as no-ops when the plugin is unavailable (for example in unit or
/// widget tests and non-macOS targets).
class WindowChromeController {
  WindowChromeController({MethodChannel? channel, bool? isMacOS})
    : _channel = channel ?? defaultChannel,
      _isMacOSOverride = isMacOS;

  static const MethodChannel defaultChannel = MethodChannel('dontskb/window');

  /// Shared application-wide window chrome controller.
  static final WindowChromeController instance = WindowChromeController();

  final MethodChannel _channel;
  final bool? _isMacOSOverride;
  final ValueNotifier<bool> _isFullScreen = ValueNotifier<bool>(false);
  bool _initialized = false;
  bool _disposed = false;

  /// Whether this controller is active on macOS.
  bool get isMacOS =>
      _isMacOSOverride ??
      (!kIsWeb && defaultTargetPlatform == TargetPlatform.macOS);

  /// Reactive full-screen state updated from macOS `NSWindowDelegate`
  /// transitions and initial `isFullScreen` queries.
  ValueListenable<bool> get isFullScreen => _isFullScreen;

  /// Current leading horizontal inset required to clear macOS traffic lights.
  ///
  /// Collapses to `0.0` in full-screen mode or on non-macOS platforms.
  double get trafficLightInset =>
      (isMacOS && !_isFullScreen.value) ? kMacTrafficLightInset : 0.0;

  /// Current top vertical clearance required below macOS traffic lights for
  /// floating left-edge surfaces.
  ///
  /// Collapses to `0.0` in full-screen mode or on non-macOS platforms.
  double get trafficLightTopClearance =>
      (isMacOS && !_isFullScreen.value) ? kMacTrafficLightTopClearance : 0.0;

  /// Registers the native `fullScreenChanged` callback and fetches the initial
  /// full-screen state. Safe to call multiple times.
  Future<void> initialize() async {
    if (!isMacOS || _disposed || _initialized) {
      return;
    }
    _initialized = true;
    _channel.setMethodCallHandler(_handleMethodCall);
    await refreshFullScreen();
  }

  /// Queries macOS for the current full-screen state and updates [isFullScreen].
  Future<bool> refreshFullScreen() async {
    if (!isMacOS || _disposed) {
      return false;
    }
    try {
      final fullScreen = await _channel.invokeMethod<bool>('isFullScreen');
      if (!_disposed && fullScreen != null) {
        _isFullScreen.value = fullScreen;
      }
    } on MissingPluginException {
      // Safe no-op in tests or environments without the macOS runner channel.
    } on PlatformException {
      // Ignore transient platform channel errors and keep last known state.
    }
    return _isFullScreen.value;
  }

  /// Initiates a native macOS window drag from the current primary mouse event.
  Future<void> startDrag() async {
    if (!isMacOS || _disposed) {
      return;
    }
    try {
      await _channel.invokeMethod<void>('startDrag');
    } on MissingPluginException {
      // Safe no-op in tests or non-macOS environments.
    } on PlatformException {
      // Safe no-op if native drag cannot start for the current event.
    }
  }

  /// Performs the user's configured macOS titlebar double-click action
  /// (zoom or minimize per `AppleActionOnDoubleClick`).
  Future<void> toggleZoom() async {
    if (!isMacOS || _disposed) {
      return;
    }
    try {
      await _channel.invokeMethod<void>('toggleZoom');
    } on MissingPluginException {
      // Safe no-op in tests or non-macOS environments.
    } on PlatformException {
      // Safe no-op on transient platform channel error.
    }
  }

  /// Overrides [isFullScreen] in tests without requiring a native channel.
  @visibleForTesting
  void setFullScreenForTesting(bool value) {
    if (!_disposed) {
      _isFullScreen.value = value;
    }
  }

  Future<void> _handleMethodCall(MethodCall call) async {
    if (_disposed) {
      return;
    }
    if (call.method == 'fullScreenChanged' && call.arguments is bool) {
      _isFullScreen.value = call.arguments as bool;
    }
  }

  /// Releases resources for locally constructed controllers.
  ///
  /// Do not dispose [WindowChromeController.instance].
  void dispose() {
    if (_disposed) {
      return;
    }
    _disposed = true;
    if (_initialized) {
      _channel.setMethodCallHandler(null);
    }
    _isFullScreen.dispose();
  }
}

/// Interactive region for transparent macOS titlebar chrome.
///
/// Primary-button dragging on non-interactive empty space starts native window
/// movement via `dontskb/window` (`startDrag`), and double-tapping empty space
/// invokes `toggleZoom`.
///
/// Double-tap detection is tracked from winning `onTapUp` events rather than
/// attaching a `DoubleTapGestureRecognizer` so the gesture arena is never held
/// open for `kDoubleTapTimeout` (300ms) when clicking interactive buttons
/// inside [child].
class WindowDragArea extends StatefulWidget {
  const WindowDragArea({
    super.key,
    this.child,
    this.controller,
    this.behavior = HitTestBehavior.translucent,
    this.enabled = true,
    @visibleForTesting this.now,
  });

  final Widget? child;
  final WindowChromeController? controller;
  final HitTestBehavior behavior;
  final bool enabled;

  /// Optional clock override for deterministic double-tap timeout tests.
  @visibleForTesting
  final DateTime Function()? now;

  @override
  State<WindowDragArea> createState() => _WindowDragAreaState();
}

class _WindowDragAreaState extends State<WindowDragArea> {
  DateTime? _lastTapAt;
  Offset? _lastTapPosition;

  void _resetLastTap() {
    _lastTapAt = null;
    _lastTapPosition = null;
  }

  void _handleTapUp(
    TapUpDetails details,
    WindowChromeController resolvedController,
  ) {
    final currentTime = (widget.now ?? DateTime.now)();
    final lastTime = _lastTapAt;
    final lastPosition = _lastTapPosition;
    if (lastTime != null &&
        lastPosition != null &&
        currentTime.difference(lastTime) <= kDoubleTapTimeout &&
        (details.globalPosition - lastPosition).distance <= kDoubleTapSlop) {
      _resetLastTap();
      unawaited(resolvedController.toggleZoom());
      return;
    }
    _lastTapAt = currentTime;
    _lastTapPosition = details.globalPosition;
  }

  @override
  Widget build(BuildContext context) {
    final resolvedController =
        widget.controller ?? WindowChromeController.instance;
    if (!widget.enabled || !resolvedController.isMacOS) {
      return widget.child ?? const SizedBox.shrink();
    }
    return GestureDetector(
      behavior: widget.behavior,
      excludeFromSemantics: true,
      onTapUp: (details) => _handleTapUp(details, resolvedController),
      onTapCancel: _resetLastTap,
      onPanStart: (_) {
        _resetLastTap();
        unawaited(resolvedController.startDrag());
      },
      child: widget.child,
    );
  }
}

/// Reserves horizontal space for macOS traffic-light buttons when windowed and
/// collapses to zero width in full-screen mode (or on non-macOS targets).
///
/// Automatically initializes the bound [WindowChromeController] on mount.
class MacTrafficLightSpacer extends StatefulWidget {
  const MacTrafficLightSpacer({
    super.key,
    this.inset = kMacTrafficLightInset,
    this.controller,
  });

  final double inset;
  final WindowChromeController? controller;

  @override
  State<MacTrafficLightSpacer> createState() => _MacTrafficLightSpacerState();
}

class _MacTrafficLightSpacerState extends State<MacTrafficLightSpacer> {
  WindowChromeController get _controller =>
      widget.controller ?? WindowChromeController.instance;

  @override
  void initState() {
    super.initState();
    unawaited(_controller.initialize());
  }

  @override
  void didUpdateWidget(covariant MacTrafficLightSpacer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      unawaited(_controller.initialize());
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_controller.isMacOS) {
      return const SizedBox.shrink();
    }
    return ValueListenableBuilder<bool>(
      valueListenable: _controller.isFullScreen,
      builder: (context, isFullScreen, _) {
        if (isFullScreen) {
          return const SizedBox.shrink();
        }
        return SizedBox(width: widget.inset);
      },
    );
  }
}
