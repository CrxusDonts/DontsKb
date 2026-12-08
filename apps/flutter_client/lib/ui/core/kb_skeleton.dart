import 'package:flutter/widgets.dart';
import 'package:skeletonizer/skeletonizer.dart';

import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Native wrapper around [Skeletonizer] that renders low-contrast `well` pulse
/// placeholders and degrades to a static [SolidColorEffect] (zero tickers) when
/// reduced motion or [KbMotion.disableContinuousAnimations] is active.
class KbSkeleton extends StatelessWidget {
  const KbSkeleton({
    super.key,
    required this.enabled,
    required this.child,
    this.ignoreContainers,
    this.justifyMultiLineText = true,
    this.ignorePointers = true,
    this.enableSwitchAnimation = true,
  }) : _mode = _KbSkeletonMode.standard;

  const KbSkeleton.zone({
    super.key,
    required this.enabled,
    required this.child,
    this.ignoreContainers,
    this.justifyMultiLineText = true,
    this.ignorePointers = true,
    this.enableSwitchAnimation = true,
  }) : _mode = _KbSkeletonMode.zone;

  const KbSkeleton.sliver({
    super.key,
    required this.enabled,
    required this.child,
    this.ignoreContainers,
    this.justifyMultiLineText = true,
    this.ignorePointers = true,
  }) : enableSwitchAnimation = false,
       _mode = _KbSkeletonMode.sliver;

  final bool enabled;
  final Widget child;
  final bool? ignoreContainers;
  final bool justifyMultiLineText;
  final bool ignorePointers;
  final bool enableSwitchAnimation;
  final _KbSkeletonMode _mode;

  static PaintingEffect effectFor(BuildContext context, KbTokens kb) {
    final baseColor = kb.well;
    final highlightColor = kb.hairline;
    if (!KbMotion.shouldAnimateAmbient(context)) {
      return SolidColorEffect(color: baseColor);
    }
    return PulseEffect(
      from: baseColor,
      to: highlightColor,
      duration: const Duration(milliseconds: 950),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final effect = effectFor(context, kb);
    final textRadius = TextBoneBorderRadius(kb.borderRadiusRibbon);
    final animateSwitch =
        enableSwitchAnimation && !KbMotion.isReduced(context);
    final switchConfig = SwitchAnimationConfig(
      duration: KbMotion.crossFadeOf(context),
      switchInCurve: KbMotion.curve,
      switchOutCurve: KbMotion.curve,
    );

    final skeleton = switch (_mode) {
      _KbSkeletonMode.standard => Skeletonizer(
        enabled: enabled,
        effect: effect,
        containersColor: null,
        textBoneBorderRadius: textRadius,
        ignoreContainers: ignoreContainers,
        justifyMultiLineText: justifyMultiLineText,
        ignorePointers: ignorePointers,
        enableSwitchAnimation: animateSwitch,
        switchAnimationConfig: switchConfig,
        child: child,
      ),
      _KbSkeletonMode.zone => Skeletonizer.zone(
        enabled: enabled,
        effect: effect,
        containersColor: null,
        textBoneBorderRadius: textRadius,
        ignoreContainers: ignoreContainers,
        justifyMultiLineText: justifyMultiLineText,
        ignorePointers: ignorePointers,
        enableSwitchAnimation: animateSwitch,
        switchAnimationConfig: switchConfig,
        child: child,
      ),
      _KbSkeletonMode.sliver => Skeletonizer.sliver(
        enabled: enabled,
        effect: effect,
        containersColor: null,
        textBoneBorderRadius: textRadius,
        ignoreContainers: ignoreContainers,
        justifyMultiLineText: justifyMultiLineText,
        ignorePointers: ignorePointers,
        child: child,
      ),
    };
    if (!enabled) return skeleton;
    if (_mode == _KbSkeletonMode.sliver) {
      return SliverSemantics(
        label: '正在加载',
        liveRegion: true,
        excludeSemantics: true,
        sliver: skeleton,
      );
    }
    return Semantics(
      label: '正在加载',
      liveRegion: true,
      excludeSemantics: true,
      child: skeleton,
    );
  }
}

enum _KbSkeletonMode { standard, zone, sliver }

/// Read-only preview for a selected item while its detail request is pending.
class KbDetailLoading extends StatelessWidget {
  const KbDetailLoading({super.key, required this.label, this.title});

  final String label;
  final String? title;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (title case final value?) ...[
              Text(
                value,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  height: 1.35,
                  color: kb.ink,
                ),
              ),
              const SizedBox(height: 8),
            ],
            Text(label, style: kb.uiTextStyle(fontSize: 13, color: kb.ink2)),
            const SizedBox(height: 20),
            const ExcludeSemantics(
              child: KbSkeleton.zone(
                enabled: true,
                child: Bone.multiText(lines: 3, fontSize: 14),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
