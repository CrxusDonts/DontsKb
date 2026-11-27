// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_models.dart';

/// Quiet Warm Editorial pill button with hover state and zero Material ripple.
class CaptureEditorialButton extends StatefulWidget {
  const CaptureEditorialButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.primary = false,
    this.danger = false,
    this.busy = false,
    this.compact = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool primary;
  final bool danger;
  final bool busy;
  final bool compact;

  @override
  State<CaptureEditorialButton> createState() => _CaptureEditorialButtonState();
}

class _CaptureEditorialButtonState extends State<CaptureEditorialButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null && !widget.busy;

    final Color bg;
    final Color fg;
    final Color? border;
    final List<BoxShadow>? shadows;
    if (widget.primary) {
      bg = !enabled
          ? kb.primary.withValues(alpha: 0.45)
          : _hovered
          ? kb.primaryHover
          : kb.primary;
      fg = kb.onPrimary;
      border = null;
      shadows = enabled ? kb.shadowCard : null;
    } else if (widget.danger) {
      bg = _hovered && enabled ? kb.dangerTint : kb.surface;
      fg = enabled ? kb.danger : kb.danger.withValues(alpha: 0.45);
      border = kb.danger.withValues(alpha: enabled ? 0.25 : 0.14);
      shadows = kb.shadowCard;
    } else {
      bg = _hovered && enabled ? kb.subtle : kb.surface;
      fg = enabled ? kb.fg : kb.fgFaint;
      border = null;
      shadows = kb.shadowCard;
    }

    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: enabled ? widget.onPressed : null,
        child: Semantics(
          button: true,
          enabled: enabled,
          label: widget.label,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            height: widget.compact ? 28 : 32,
            padding: EdgeInsets.symmetric(horizontal: widget.compact ? 10 : 12),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusControl,
              border: border == null ? null : Border.all(color: border),
              boxShadow: shadows,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (widget.busy) ...[
                  SizedBox(
                    width: 13,
                    height: 13,
                    child: CircularProgressIndicator(
                      strokeWidth: 1.8,
                      color: fg,
                    ),
                  ),
                  const SizedBox(width: 6),
                ] else if (widget.icon != null) ...[
                  Icon(widget.icon, size: 14, color: fg),
                  const SizedBox(width: 6),
                ],
                Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: widget.compact ? 12 : 12.5,
                    fontWeight: FontWeight.w500,
                    height: 1.2,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Editorial 6px tag chip with optional filter click, AI badge, and delete button.
class CaptureTagChip extends StatefulWidget {
  const CaptureTagChip({
    super.key,
    required this.label,
    this.prefix = '#',
    this.suggested = false,
    this.active = false,
    this.onTap,
    this.onDelete,
    this.deleteTooltip,
  });

  final String label;
  final String prefix;
  final bool suggested;
  final bool active;
  final VoidCallback? onTap;
  final VoidCallback? onDelete;
  final String? deleteTooltip;

  @override
  State<CaptureTagChip> createState() => _CaptureTagChipState();
}

class _CaptureTagChipState extends State<CaptureTagChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.suggested
        ? kb.accentSoft
        : widget.active
        ? kb.tint
        : _hovered && widget.onTap != null
        ? kb.hover
        : kb.subtle;
    final fg = widget.suggested
        ? kb.accentFg
        : widget.active
        ? kb.tintFg
        : kb.fgMuted;

    return MouseRegion(
      cursor: widget.onTap != null
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: AnimatedContainer(
        duration: KbMotion.fastOf(context),
        curve: KbMotion.curve,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: kb.borderRadiusMenuItem,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: widget.onTap,
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  8,
                  3.5,
                  widget.onDelete == null ? 8 : 4,
                  3.5,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (widget.suggested) ...[
                      Icon(LucideIcons.sparkles, size: 11, color: kb.accent),
                      const SizedBox(width: 4),
                    ],
                    Text(
                      '${widget.prefix}${widget.label}',
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w500,
                        height: 1.25,
                        color: fg,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (widget.onDelete != null)
              Tooltip(
                message: widget.deleteTooltip ?? '移除标签 ${widget.label}',
                child: MouseRegion(
                  cursor: SystemMouseCursors.click,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: widget.onDelete,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(2, 4, 5, 4),
                      child: Icon(LucideIcons.x, size: 11, color: kb.fgFaint),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Editorial segmented control (`kb.sidebar` track + `kb.surface` active thumb).
class CaptureSegmentedControl<T> extends StatelessWidget {
  const CaptureSegmentedControl({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
    this.semanticLabel,
  });

  final T value;
  final List<({T value, String label, IconData? icon})> options;
  final ValueChanged<T> onChanged;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      label: semanticLabel,
      child: Container(
        padding: const EdgeInsets.all(2.5),
        decoration: BoxDecoration(
          color: kb.subtle,
          borderRadius: kb.borderRadiusControl,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final option in options)
              _CaptureSegmentItem(
                label: option.label,
                icon: option.icon,
                selected: option.value == value,
                onTap: () {
                  if (option.value != value) onChanged(option.value);
                },
              ),
          ],
        ),
      ),
    );
  }
}

class _CaptureSegmentItem extends StatefulWidget {
  const _CaptureSegmentItem({
    required this.label,
    required this.selected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final IconData? icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_CaptureSegmentItem> createState() => _CaptureSegmentItemState();
}

class _CaptureSegmentItemState extends State<_CaptureSegmentItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Semantics(
          button: true,
          selected: widget.selected,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.surface
                  : _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (widget.icon != null) ...[
                  Icon(
                    widget.icon,
                    size: 13,
                    color: widget.selected ? kb.fg : kb.fgMuted,
                  ),
                  const SizedBox(width: 5),
                ],
                Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: widget.selected
                        ? FontWeight.w500
                        : FontWeight.w400,
                    height: 1.2,
                    color: widget.selected ? kb.fg : kb.fgMuted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Clean inline alert strip replacing MaterialBanner / raw red error lines.
class CaptureInlineAlert extends StatelessWidget {
  const CaptureInlineAlert({
    super.key,
    required this.message,
    this.tone = KbStatusTone.danger,
    this.onDismiss,
    this.action,
  });

  final String message;
  final KbStatusTone tone;
  final VoidCallback? onDismiss;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (bg, fg, border) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        kb.danger.withValues(alpha: 0.25),
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        kb.warning.withValues(alpha: 0.25),
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        kb.success.withValues(alpha: 0.25),
      ),
      _ => (kb.subtle, kb.fgMuted, kb.line),
    };

    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: kb.borderRadiusControl,
          border: Border.all(color: border),
        ),
        child: Row(
          children: [
            Icon(LucideIcons.circleAlert, size: 15, color: fg),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                message,
                style: kb.uiTextStyle(fontSize: 12.5, height: 1.4, color: fg),
              ),
            ),
            if (action != null) ...[const SizedBox(width: 8), action!],
            if (onDismiss != null)
              IconButton(
                onPressed: onDismiss,
                icon: Icon(LucideIcons.x, size: 14, color: fg),
                tooltip: '关闭提示',
                visualDensity: VisualDensity.compact,
                constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
                padding: EdgeInsets.zero,
              ),
          ],
        ),
      ),
    );
  }
}

/// Controlled floating dark pill toast (undo receipts & quick confirmations).
///
/// Works identically inside [ShadApp] and standalone [MaterialApp] widget tests.
class CaptureFloatingToast extends StatelessWidget {
  const CaptureFloatingToast({
    super.key,
    required this.notice,
    required this.onDismiss,
  });

  final CaptureToastNotice notice;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: Colors.transparent,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 420),
        padding: const EdgeInsets.fromLTRB(14, 9, 10, 9),
        decoration: BoxDecoration(
          color: kb.floatBg,
          borderRadius: kb.borderRadiusSurface,
          border: Border.all(color: kb.lineStrong.withValues(alpha: 0.22)),
          boxShadow: kb.shadowOverlay,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(
              child: Text(
                notice.message,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  height: 1.35,
                  color: kb.floatFg,
                ),
              ),
            ),
            if (notice.actionLabel != null && notice.onAction != null) ...[
              const SizedBox(width: 12),
              MouseRegion(
                cursor: SystemMouseCursors.click,
                child: GestureDetector(
                  onTap: notice.onAction,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: kb.primary,
                      borderRadius: kb.borderRadiusMenuItem,
                    ),
                    child: Text(
                      notice.actionLabel!,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        height: 1.2,
                        color: kb.onPrimary,
                      ),
                    ),
                  ),
                ),
              ),
            ],
            const SizedBox(width: 6),
            MouseRegion(
              cursor: SystemMouseCursors.click,
              child: GestureDetector(
                onTap: onDismiss,
                child: Tooltip(
                  message: '关闭通知',
                  child: Padding(
                    padding: const EdgeInsets.all(4),
                    child: Icon(
                      LucideIcons.x,
                      size: 13,
                      color: kb.floatFg.withValues(alpha: 0.72),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Warm Editorial skeleton card list used during initial inbox loading.
class CaptureLoadingSkeleton extends StatelessWidget {
  const CaptureLoadingSkeleton({
    super.key,
    required this.masonry,
    required this.width,
  });

  final bool masonry;
  final double width;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final columns = masonry ? (width >= 840 ? 3 : (width >= 540 ? 2 : 1)) : 1;
    Widget card(int lines) => Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 48,
                height: 12,
                decoration: BoxDecoration(
                  color: kb.subtle,
                  borderRadius: kb.borderRadiusMenuItem,
                ),
              ),
              const Spacer(),
              Container(
                width: 24,
                height: 12,
                decoration: BoxDecoration(
                  color: kb.subtle,
                  borderRadius: kb.borderRadiusMenuItem,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            '这是一条正在加载中的收藏卡片标题占位内容',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(fontSize: 14, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 8),
          for (var i = 0; i < lines; i++) ...[
            Text(
              i == lines - 1
                  ? '用于保持温润纸感加载节奏的简短摘要占位。'
                  : '卡片正文摘要占位行，模拟收集箱真实阅读密度与行距节奏。',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
            ),
            if (i + 1 < lines) const SizedBox(height: 4),
          ],
        ],
      ),
    );

    if (columns == 1) {
      return KbSkeleton(
        enabled: true,
        child: Column(children: [card(2), card(3), card(2)]),
      );
    }

    return KbSkeleton(
      enabled: true,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var col = 0; col < columns; col++) ...[
            if (col > 0) const SizedBox(width: 12),
            Expanded(
              child: Column(
                children: [card(col.isEven ? 3 : 2), card(col.isEven ? 2 : 3)],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
