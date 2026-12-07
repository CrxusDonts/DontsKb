// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';

/// Height of the slim zero-bottom-bar mobile top bar (`48dp`).
const double kWorkspaceMobileTopBarHeight = 48.0;

/// Height of the centered frosted-glass 3-segment capsule inside [WorkspaceMobileTopBar].
const double kWorkspaceMobileTopCapsuleHeight = 36.0;

/// Diameter of the warm-glow mobile floating action button (`52dp`).
const double kWorkspaceMobileFabSize = 52.0;

/// Ordered primary mobile destinations (`Agent · 收集 · 文档`).
const List<(String, String, IconData, String)> workspaceMobilePrimaryTabs =
    <(String, String, IconData, String)>[
      ('/agent', 'Agent', LucideIcons.sparkles, 'mobile-top-nav-agent'),
      ('/captures', '收集', LucideIcons.inbox, 'mobile-top-nav-captures'),
      ('/documents', '文档', LucideIcons.fileText, 'mobile-top-nav-documents'),
    ];

/// Exposes mobile & wide-foldable shell state and shell-level actions to child
/// workspace routes without coupling features directly to `DontsKbApp`.
class WorkspaceMobileShellScope extends InheritedWidget {
  const WorkspaceMobileShellScope({
    super.key,
    required this.mode,
    required this.isMobile,
    required this.currentPath,
    required this.captureCount,
    required this.agentHasAttention,
    required this.username,
    required this.onNavigate,
    required this.onSearch,
    required this.onOpenAccountSheet,
    required this.onOpenQuickCapture,
    required this.onBackToPrimary,
    required super.child,
  });

  final WorkspaceViewportMode mode;
  final bool isMobile;
  final String currentPath;
  final int captureCount;
  final bool agentHasAttention;
  final String username;
  final ValueChanged<String> onNavigate;
  final VoidCallback onSearch;
  final VoidCallback onOpenAccountSheet;
  final VoidCallback onOpenQuickCapture;
  final VoidCallback onBackToPrimary;

  static WorkspaceMobileShellScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<WorkspaceMobileShellScope>();

  static WorkspaceMobileShellScope of(BuildContext context) {
    final scope = maybeOf(context);
    assert(scope != null, 'No WorkspaceMobileShellScope found in context.');
    return scope!;
  }

  @override
  bool updateShouldNotify(covariant WorkspaceMobileShellScope oldWidget) =>
      mode != oldWidget.mode ||
      isMobile != oldWidget.isMobile ||
      currentPath != oldWidget.currentPath ||
      captureCount != oldWidget.captureCount ||
      agentHasAttention != oldWidget.agentHasAttention ||
      username != oldWidget.username;
}

/// 48dp zero-bottom-bar mobile primary top bar:
/// - Optional 40x40 [leading] control (e.g. session drawer `[≡]` or search `[🔍]`)
/// - Centered 36dp frosted-glass 3-segment capsule (`Agent | 收集 | 文档`) using
///   [KbSlidingTrack] + `well` active pill + amber icon/label (`DESIGN.md` Hard
///   Rules) + attention/capture dots + horizontal swipe gesture
/// - Trailing 40x40 circular avatar button opening the mobile account sheet.
class WorkspaceMobileTopBar extends StatefulWidget {
  const WorkspaceMobileTopBar({
    super.key,
    this.leading,
    this.currentPath,
    this.captureCount,
    this.agentHasAttention,
    this.username,
    this.onNavigate,
    this.onOpenAccountSheet,
    this.enableBlur = true,
    this.padding = const EdgeInsets.symmetric(horizontal: 12),
  });

  final Widget? leading;
  final String? currentPath;
  final int? captureCount;
  final bool? agentHasAttention;
  final String? username;
  final ValueChanged<String>? onNavigate;
  final VoidCallback? onOpenAccountSheet;
  final bool enableBlur;
  final EdgeInsetsGeometry padding;

  @override
  State<WorkspaceMobileTopBar> createState() => _WorkspaceMobileTopBarState();
}

class _WorkspaceMobileTopBarState extends State<WorkspaceMobileTopBar> {
  double _swipeDelta = 0.0;

  void _switchByDelta(
    int delta, {
    required int currentIndex,
    required ValueChanged<String>? onNavigate,
  }) {
    if (onNavigate == null || currentIndex < 0) return;
    final nextIndex = (currentIndex + delta).clamp(
      0,
      workspaceMobilePrimaryTabs.length - 1,
    );
    if (nextIndex == currentIndex) return;
    onNavigate(workspaceMobilePrimaryTabs[nextIndex].$1);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final scope = WorkspaceMobileShellScope.maybeOf(context);
    final currentPath = widget.currentPath ?? scope?.currentPath ?? '/agent';
    final captureCount = widget.captureCount ?? scope?.captureCount ?? 0;
    final agentHasAttention =
        widget.agentHasAttention ?? scope?.agentHasAttention ?? false;
    final username = widget.username ?? scope?.username ?? '';
    final onNavigate = widget.onNavigate ?? scope?.onNavigate;
    final onOpenAccountSheet =
        widget.onOpenAccountSheet ?? scope?.onOpenAccountSheet;

    final selectedIndex = workspaceMobilePrimaryTabs.indexWhere(
      (item) => item.$1 == currentPath,
    );
    final avatarGlyph = _avatarInitial(username);

    return SizedBox(
      height: kWorkspaceMobileTopBarHeight,
      child: Padding(
        padding: widget.padding,
        child: Row(
          children: <Widget>[
            SizedBox(
              width: 40,
              height: 40,
              child: widget.leading == null
                  ? null
                  : Center(child: widget.leading),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 236),
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onHorizontalDragStart: (_) => _swipeDelta = 0.0,
                    onHorizontalDragUpdate: (details) {
                      _swipeDelta += details.delta.dx;
                    },
                    onHorizontalDragCancel: () => _swipeDelta = 0.0,
                    onHorizontalDragEnd: (details) {
                      final velocity = details.primaryVelocity ?? 0.0;
                      final delta = _swipeDelta;
                      _swipeDelta = 0.0;
                      if (velocity < -120 || delta <= -28) {
                        _switchByDelta(
                          1,
                          currentIndex: selectedIndex,
                          onNavigate: onNavigate,
                        );
                      } else if (velocity > 120 || delta >= 28) {
                        _switchByDelta(
                          -1,
                          currentIndex: selectedIndex,
                          onNavigate: onNavigate,
                        );
                      }
                    },
                    child: KbGlassCapsule(
                      key: const ValueKey('mobile-top-nav-capsule'),
                      material: KbGlassMaterial.chrome,
                      height: kWorkspaceMobileTopCapsuleHeight,
                      padding: const EdgeInsets.all(3),
                      enableBlur: widget.enableBlur,
                      child: KbSlidingTrack(
                        selectedIndex: selectedIndex,
                        expand: true,
                        duration: KbMotion.navPill,
                        curve: KbMotion.easeOut,
                        thumb: DecoratedBox(
                          key: const ValueKey('mobile-top-nav-active-pill'),
                          decoration: BoxDecoration(
                            color: kb.well,
                            borderRadius: kb.borderRadiusFull,
                          ),
                        ),
                        children: <Widget>[
                          for (final (route, label, icon, keyName)
                              in workspaceMobilePrimaryTabs)
                            _TopNavSegment(
                              key: ValueKey(keyName),
                              label: label,
                              icon: icon,
                              selected: currentPath == route,
                              showDot:
                                  (route == '/captures' && captureCount > 0) ||
                                  (route == '/agent' && agentHasAttention),
                              dotKey: route == '/captures'
                                  ? const ValueKey(
                                      'mobile-top-nav-captures-dot',
                                    )
                                  : route == '/agent'
                                  ? const ValueKey('mobile-top-nav-agent-dot')
                                  : null,
                              onTap: () => onNavigate?.call(route),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            KbGlassCircleButton(
              key: const ValueKey('mobile-top-bar-avatar'),
              tooltip: '账号与工具',
              semanticLabel: '账号与工具',
              size: 40,
              iconSize: 18,
              enableBlur: widget.enableBlur,
              onPressed: onOpenAccountSheet,
              child: avatarGlyph != null
                  ? Text(
                      avatarGlyph,
                      style: kb.uiTextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        height: 1.0,
                        color: kb.ink,
                      ),
                    )
                  : Icon(LucideIcons.user, size: 17, color: kb.ink),
            ),
          ],
        ),
      ),
    );
  }
}

/// 52dp warm-glow circular `+` floating action button tucked neatly
/// bottom-right above `SafeArea.bottom`.
class WorkspaceMobileFab extends StatelessWidget {
  const WorkspaceMobileFab({
    super.key,
    this.onPressed,
    this.icon = LucideIcons.plus,
    this.tooltip = '随手记',
    this.semanticLabel,
    this.buttonKey,
    this.padding = const EdgeInsets.fromLTRB(0, 0, 16, 16),
    this.alignBottomRight = true,
  });

  final VoidCallback? onPressed;
  final IconData icon;
  final String tooltip;
  final String? semanticLabel;
  final Key? buttonKey;
  final EdgeInsetsGeometry padding;
  final bool alignBottomRight;

  @override
  Widget build(BuildContext context) {
    final effectiveOnPressed =
        onPressed ?? WorkspaceMobileShellScope.maybeOf(context)?.onOpenQuickCapture;
    final button = SafeArea(
      top: false,
      left: false,
      child: Padding(
        padding: padding,
        child: KbGlassCircleButton(
          key: buttonKey ?? const ValueKey('mobile-floating-fab'),
          tooltip: tooltip,
          semanticLabel: semanticLabel ?? tooltip,
          icon: icon,
          size: kWorkspaceMobileFabSize,
          iconSize: 22,
          glow: true,
          enableBlur: false,
          onPressed: effectiveOnPressed,
        ),
      ),
    );
    if (!alignBottomRight) return button;
    return Align(alignment: Alignment.bottomRight, child: button);
  }
}

class _TopNavSegment extends StatefulWidget {
  const _TopNavSegment({
    super.key,
    required this.label,
    required this.icon,
    required this.selected,
    required this.showDot,
    required this.onTap,
    this.dotKey,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final bool showDot;
  final Key? dotKey;
  final VoidCallback onTap;

  @override
  State<_TopNavSegment> createState() => _TopNavSegmentState();
}

class _TopNavSegmentState extends State<_TopNavSegment> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected ? kb.amber : kb.ink2;
    final reduced = KbMotion.isReduced(context);

    final content = TweenAnimationBuilder<Color?>(
      tween: ColorTween(end: fg),
      duration: KbMotion.navPillOf(context),
      curve: KbMotion.easeOut,
      builder: (context, animatedColor, _) {
        final resolvedFg = animatedColor ?? fg;
        return Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(widget.icon, size: 13, color: resolvedFg),
                  const SizedBox(width: 3),
                  Stack(
                    clipBehavior: Clip.none,
                    children: <Widget>[
                      Text(
                        widget.label,
                        maxLines: 1,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: widget.selected
                              ? FontWeight.w600
                              : FontWeight.w500,
                          height: 1.2,
                          color: resolvedFg,
                        ),
                      ),
                      if (widget.showDot)
                        Positioned(
                          right: -6,
                          top: -1,
                          child: SizedBox.square(
                            key: widget.dotKey,
                            dimension: 5.5,
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                color: kb.amber,
                                shape: BoxShape.circle,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );

    return Semantics(
      button: true,
      selected: widget.selected,
      label: widget.label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _pressed = true),
        onTapUp: (_) => setState(() => _pressed = false),
        onTapCancel: () => setState(() => _pressed = false),
        onTap: widget.onTap,
        child: reduced
            ? content
            : AnimatedScale(
                scale: _pressed ? 0.96 : 1.0,
                duration: KbMotion.pressOf(context),
                curve: KbMotion.curve,
                child: AnimatedOpacity(
                  opacity: _pressed ? 0.72 : 1.0,
                  duration: KbMotion.pressOf(context),
                  curve: KbMotion.curve,
                  child: content,
                ),
              ),
      ),
    );
  }
}

String? _avatarInitial(String username) {
  final trimmed = username.trim();
  if (trimmed.isEmpty) return null;
  return String.fromCharCode(trimmed.runes.first).toUpperCase();
}
