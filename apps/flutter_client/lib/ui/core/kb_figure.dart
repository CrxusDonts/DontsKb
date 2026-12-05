import 'package:flutter/widgets.dart';

import 'kb_tokens.dart';

/// Standard Native figure display tiers (`DESIGN.md` §3).
enum KbFigureSize {
  /// 96pt (72pt on compact widths) with ~40% unit on the same baseline.
  hero,

  /// 64pt (52pt on compact widths) panel figure with ~40% unit.
  panel,

  /// 36pt (32pt on compact widths) stat-tile figure with ~47% unit.
  tile,
}

/// One digit + optional unit pair rendered inside [KbFigure].
@immutable
class KbFigurePart {
  const KbFigurePart({required this.value, this.unit, this.unitPrefix = false});

  final String value;
  final String? unit;
  final bool unitPrefix;
}

/// Native medium-weight (`FontWeight.w500`) proportional figure paired with a
/// baseline-aligned `ink2` unit at ~40% size (`DESIGN.md` §3 & §4).
class KbFigure extends StatelessWidget {
  const KbFigure({
    super.key,
    this.size = KbFigureSize.hero,
    this.value,
    this.unit,
    this.unitPrefix = false,
    this.parts,
    this.compact = false,
    this.digitSize,
    this.unitSize,
    this.color,
    this.unitColor,
    this.textAlign = TextAlign.start,
  }) : assert(
         value != null || (parts != null && parts.length > 0),
         'Provide either value or non-empty parts.',
       );

  final KbFigureSize size;
  final String? value;
  final String? unit;
  final bool unitPrefix;
  final List<KbFigurePart>? parts;
  final bool compact;
  final double? digitSize;
  final double? unitSize;
  final Color? color;
  final Color? unitColor;
  final TextAlign textAlign;

  (double, double) _resolveSizes(BuildContext context) {
    final width = MediaQuery.maybeSizeOf(context)?.width ?? 400.0;
    final narrow = compact || width < 390.0;
    final (defaultDigit, defaultUnit) = switch (size) {
      KbFigureSize.hero => narrow ? (72.0, 30.0) : (96.0, 38.0),
      KbFigureSize.panel => narrow ? (52.0, 22.0) : (64.0, 26.0),
      KbFigureSize.tile => narrow ? (32.0, 15.0) : (36.0, 17.0),
    };
    return (digitSize ?? defaultDigit, unitSize ?? defaultUnit);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (resolvedDigit, resolvedUnit) = _resolveSizes(context);
    final tracking = -resolvedDigit * 0.025;
    final pairGap = resolvedDigit * 0.13;
    final resolvedItems = (parts != null && parts!.isNotEmpty)
        ? parts!
        : <KbFigurePart>[
            KbFigurePart(value: value!, unit: unit, unitPrefix: unitPrefix),
          ];

    final digitStyle = kb.uiTextStyle(
      fontSize: resolvedDigit,
      fontWeight: FontWeight.w500,
      height: 1.05,
      letterSpacing: tracking,
      color: color ?? kb.ink,
    );
    final resolvedUnitStyle = kb.uiTextStyle(
      fontSize: resolvedUnit,
      fontWeight: FontWeight.w500,
      height: 1.05,
      letterSpacing: 0,
      color: unitColor ?? kb.ink2,
    );

    final spans = <InlineSpan>[];
    for (var i = 0; i < resolvedItems.length; i++) {
      final part = resolvedItems[i];
      if (i > 0) {
        spans.add(
          WidgetSpan(
            alignment: PlaceholderAlignment.baseline,
            baseline: TextBaseline.alphabetic,
            child: SizedBox(width: pairGap),
          ),
        );
      }
      final hasUnit = part.unit != null && part.unit!.isNotEmpty;
      if (hasUnit && part.unitPrefix) {
        spans.add(TextSpan(text: part.unit, style: resolvedUnitStyle));
        spans.add(
          const WidgetSpan(
            alignment: PlaceholderAlignment.baseline,
            baseline: TextBaseline.alphabetic,
            child: SizedBox(width: 3),
          ),
        );
      }
      spans.add(TextSpan(text: part.value, style: digitStyle));
      if (hasUnit && !part.unitPrefix) {
        spans.add(
          const WidgetSpan(
            alignment: PlaceholderAlignment.baseline,
            baseline: TextBaseline.alphabetic,
            child: SizedBox(width: 3),
          ),
        );
        spans.add(TextSpan(text: part.unit, style: resolvedUnitStyle));
      }
    }

    return Text.rich(
      TextSpan(children: spans),
      textAlign: textAlign,
      textScaler: TextScaler.noScaling,
    );
  }
}
