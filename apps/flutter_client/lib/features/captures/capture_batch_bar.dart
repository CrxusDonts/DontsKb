// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

/// Floating frosted-glass capsule batch action bar, positioned
/// above the bottom edge with slide-up + fade transition. Supports 1–5
/// selected cards -> Agent organize, plus batch archive/trash/restore.
class CaptureBatchBar extends StatelessWidget {
  const CaptureBatchBar({
    super.key,
    required this.selectedCount,
    required this.trashedView,
    required this.busy,
    required this.onOrganizeWithAgent,
    required this.onArchiveSelected,
    required this.onTrashSelected,
    required this.onRestoreSelected,
    required this.onClear,
  });

  final int selectedCount;
  final bool trashedView;
  final bool busy;
  final VoidCallback onOrganizeWithAgent;
  final VoidCallback onArchiveSelected;
  final VoidCallback onTrashSelected;
  final VoidCallback onRestoreSelected;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final visible = selectedCount > 0;
    final duration = KbMotion.overlayOf(context);
    final canOrganize =
        !trashedView && !busy && selectedCount >= 1 && selectedCount <= 5;

    final compact = isCompactViewport(context);
    final barActions = <Widget>[
      Text(
        '已选 $selectedCount 张',
        style: kb.tabularTextStyle(
          fontSize: 12.5,
          fontWeight: FontWeight.w600,
          color: kb.ink,
        ),
      ),
      if (!trashedView) ...[
        _BatchPillAction(
          icon: LucideIcons.sparkles,
          label: selectedCount > 5 ? '最多 5 张给 Agent' : '用 Agent 整理',
          primary: true,
          enabled: canOrganize,
          onTap: onOrganizeWithAgent,
        ),
        _BatchPillAction(
          icon: LucideIcons.archive,
          label: '归档',
          enabled: !busy,
          onTap: onArchiveSelected,
        ),
        _BatchPillAction(
          icon: LucideIcons.trash2,
          label: '移到回收站',
          enabled: !busy,
          onTap: onTrashSelected,
        ),
      ] else
        _BatchPillAction(
          icon: LucideIcons.rotateCcw,
          label: '恢复',
          primary: true,
          enabled: !busy,
          onTap: onRestoreSelected,
        ),
      Tooltip(
        message: '取消选择',
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          child: GestureDetector(
            onTap: onClear,
            child: Padding(
              padding: const EdgeInsets.all(5),
              child: Icon(LucideIcons.x, size: 15, color: kb.ink2),
            ),
          ),
        ),
      ),
    ];

    final actionsWrap = Wrap(
      spacing: compact ? 6 : 8,
      runSpacing: 6,
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: barActions,
    );

    return IgnorePointer(
      ignoring: !visible,
      child: AnimatedSlide(
        duration: duration,
        curve: KbMotion.curve,
        offset: visible ? Offset.zero : const Offset(0, 0.35),
        child: AnimatedOpacity(
          duration: duration,
          curve: KbMotion.curve,
          opacity: visible ? 1 : 0,
          child: Material(
            color: Colors.transparent,
            child: KeyedSubtree(
              key: const ValueKey('capture-batch-bar'),
              child: compact
                  ? KbGlassPanel.chrome(
                      radius: kb.radiusPanel,
                      shadows: kb.shadowOverlay,
                      padding: const EdgeInsets.fromLTRB(14, 9, 12, 9),
                      child: actionsWrap,
                    )
                  : KbGlassCapsule(
                      material: KbGlassMaterial.chrome,
                      shadows: kb.shadowOverlay,
                      padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                      child: actionsWrap,
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _BatchPillAction extends StatefulWidget {
  const _BatchPillAction({
    required this.icon,
    required this.label,
    required this.enabled,
    required this.onTap,
    this.primary = false,
  });

  final IconData icon;
  final String label;
  final bool enabled;
  final bool primary;
  final VoidCallback onTap;

  @override
  State<_BatchPillAction> createState() => _BatchPillActionState();
}

class _BatchPillActionState extends State<_BatchPillAction> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.primary
        ? (!widget.enabled
              ? kb.glow.withValues(alpha: 0.45)
              : _hovered
              ? kb.glowHover
              : kb.glow)
        : (_hovered && widget.enabled ? kb.hover : kb.well);
    final fg = widget.primary
        ? (widget.enabled ? kb.onGlow : kb.onGlow.withValues(alpha: 0.5))
        : (widget.enabled ? kb.ink : kb.ink3);

    return MouseRegion(
      cursor: widget.enabled
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.enabled ? widget.onTap : null,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusFull,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(widget.icon, size: 13, color: fg),
              const SizedBox(width: 5),
              Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: widget.primary
                      ? FontWeight.w600
                      : FontWeight.w500,
                  height: 1.2,
                  color: fg,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
