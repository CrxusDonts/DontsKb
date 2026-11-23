// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

/// Floating dark pill batch action bar (`kb.floatBg` / `kb.floatFg`), positioned
/// 16px from the bottom with 140ms slide-up + fade transition. Supports 1–5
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
            child: Container(
              key: const ValueKey('capture-batch-bar'),
              padding: const EdgeInsets.fromLTRB(14, 8, 10, 8),
              decoration: BoxDecoration(
                color: kb.floatBg,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(
                  color: kb.lineStrong.withValues(alpha: 0.24),
                ),
                boxShadow: kb.shadowOverlay,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '已选 $selectedCount 张',
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: kb.floatFg,
                    ),
                  ),
                  const SizedBox(width: 12),
                  if (!trashedView) ...[
                    _BatchPillAction(
                      icon: LucideIcons.sparkles,
                      label: selectedCount > 5 ? '最多 5 张给 Agent' : '用 Agent 整理',
                      primary: true,
                      enabled: canOrganize,
                      onTap: onOrganizeWithAgent,
                    ),
                    const SizedBox(width: 6),
                    _BatchPillAction(
                      icon: LucideIcons.archive,
                      label: '归档',
                      enabled: !busy,
                      onTap: onArchiveSelected,
                    ),
                    const SizedBox(width: 4),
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
                  const SizedBox(width: 6),
                  Tooltip(
                    message: '取消选择',
                    child: MouseRegion(
                      cursor: SystemMouseCursors.click,
                      child: GestureDetector(
                        onTap: onClear,
                        child: Padding(
                          padding: const EdgeInsets.all(5),
                          child: Icon(
                            LucideIcons.x,
                            size: 14,
                            color: kb.floatFg.withValues(alpha: 0.72),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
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
              ? kb.primary.withValues(alpha: 0.4)
              : _hovered
              ? kb.primaryHover
              : kb.primary)
        : (_hovered && widget.enabled
              ? kb.floatFg.withValues(alpha: 0.14)
              : kb.floatFg.withValues(alpha: 0.08));
    final fg = widget.primary
        ? kb.onPrimary
        : (widget.enabled ? kb.floatFg : kb.floatFg.withValues(alpha: 0.45));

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
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(999),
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
                  fontWeight: FontWeight.w500,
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
