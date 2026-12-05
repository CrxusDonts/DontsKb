// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_card_sections.dart';
import 'capture_models.dart';

/// Top metadata and hover triage header bar for desktop [CaptureCardTile].
class CaptureCardHeader extends StatelessWidget {
  const CaptureCardHeader({
    super.key,
    required this.data,
    required this.multiSelected,
    required this.showSelectToggle,
    required this.hovered,
    required this.busy,
    required this.onToggleSelect,
    required this.onAction,
    required this.onOpenLink,
  });

  final CaptureCardViewData data;
  final bool multiSelected;
  final bool showSelectToggle;
  final bool hovered;
  final bool busy;
  final VoidCallback onToggleSelect;
  final ValueChanged<CaptureCardAction> onAction;
  final ValueChanged<Uri> onOpenLink;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final kindLabel = captureKindLabel(data.kind);
    return Row(
      children: [
        SizedBox(
          width: 16,
          height: 16,
          child: showSelectToggle
              ? Tooltip(
                  message: multiSelected ? '取消选择' : '选择卡片',
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    child: GestureDetector(
                      key: ValueKey('capture-card-select-${data.id}'),
                      behavior: HitTestBehavior.opaque,
                      onTap: onToggleSelect,
                      child: Center(
                        child: Icon(
                          multiSelected
                              ? LucideIcons.squareCheck
                              : LucideIcons.square,
                          size: 15,
                          color: multiSelected ? kb.ink : kb.ink3,
                        ),
                      ),
                    ),
                  ),
                )
              : Center(
                  child: Icon(
                    captureKindIcon(data.kind),
                    size: 14,
                    color: kb.ink2,
                  ),
                ),
        ),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            kindLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.ink3,
            ),
          ),
        ),
        IgnorePointer(
          ignoring: !(hovered && !busy),
          child: AnimatedOpacity(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            opacity: hovered && !busy ? 1 : 0,
            child: hovered && !busy
                ? Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (!data.trashed) ...[
                        CaptureCardTriageButton(
                          icon: data.pinned
                              ? LucideIcons.pinOff
                              : LucideIcons.pin,
                          tooltip: data.pinned ? '取消置顶' : '置顶',
                          color: data.pinned ? kb.amber : kb.ink2,
                          onTap: () => onAction(CaptureCardAction.pin),
                        ),
                        CaptureCardTriageButton(
                          icon: data.archived
                              ? LucideIcons.archiveRestore
                              : LucideIcons.archive,
                          tooltip: data.archived ? '取消归档' : '归档',
                          color: kb.ink2,
                          onTap: () => onAction(CaptureCardAction.archive),
                        ),
                        CaptureCardTriageButton(
                          icon: LucideIcons.trash2,
                          tooltip: '移到回收站',
                          color: kb.ink2,
                          onTap: () => onAction(CaptureCardAction.trash),
                        ),
                      ] else
                        CaptureCardTriageButton(
                          icon: LucideIcons.rotateCcw,
                          tooltip: '恢复',
                          color: kb.ink2,
                          onTap: () => onAction(CaptureCardAction.restore),
                        ),
                    ],
                  )
                : const SizedBox.shrink(),
          ),
        ),
        if (data.kind == 'link' && data.source != null)
          CaptureCardTriageButton(
            icon: LucideIcons.externalLink,
            tooltip: '打开原始链接',
            color: kb.ink2,
            onTap: () => onOpenLink(data.source!),
          ),
        if (data.pending && !hovered)
          Padding(
            padding: const EdgeInsets.only(right: 6),
            child: Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(
                color: kb.amber,
                shape: BoxShape.circle,
              ),
            ),
          ),
        if (data.pinned && !hovered)
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Icon(LucideIcons.pin, size: 13, color: kb.amber),
          ),
        CaptureCardActionsMenu(
          id: data.id,
          pinned: data.pinned,
          archived: data.archived,
          trashed: data.trashed,
          busy: busy,
          onAction: onAction,
        ),
      ],
    );
  }
}

/// Overflow menu for pin, archive, trash, restore, and permanent delete actions.
class CaptureCardActionsMenu extends StatelessWidget {
  const CaptureCardActionsMenu({
    super.key,
    required this.id,
    required this.pinned,
    required this.archived,
    required this.trashed,
    required this.busy,
    required this.onAction,
  });

  final String id;
  final bool pinned;
  final bool archived;
  final bool trashed;
  final bool busy;
  final ValueChanged<CaptureCardAction> onAction;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return PopupMenuButton<CaptureCardAction>(
      key: ValueKey('capture-card-actions-$id'),
      tooltip: '卡片操作',
      enabled: !busy,
      padding: EdgeInsets.zero,
      style: IconButton.styleFrom(
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        minimumSize: const Size(26, 26),
        padding: EdgeInsets.zero,
      ),
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.ink2),
      onSelected: onAction,
      itemBuilder: (menuContext) => [
        if (trashed) ...[
          kbPopupMenuItem(
            menuContext,
            value: CaptureCardAction.restore,
            icon: LucideIcons.rotateCcw,
            label: '恢复',
          ),
          kbPopupMenuItem(
            menuContext,
            value: CaptureCardAction.delete,
            icon: LucideIcons.trash2,
            label: '永久删除',
            destructive: true,
          ),
        ] else ...[
          kbPopupMenuItem(
            menuContext,
            value: CaptureCardAction.pin,
            icon: pinned ? LucideIcons.pinOff : LucideIcons.pin,
            label: pinned ? '取消置顶' : '置顶',
          ),
          kbPopupMenuItem(
            menuContext,
            value: CaptureCardAction.archive,
            icon: archived ? LucideIcons.archiveRestore : LucideIcons.archive,
            label: archived ? '取消归档' : '归档',
          ),
          kbPopupMenuItem(
            menuContext,
            value: CaptureCardAction.trash,
            icon: LucideIcons.trash2,
            label: '移到回收站',
            destructive: true,
          ),
        ],
      ],
    );
  }
}

/// Compact bare icon trigger used in capture card triage and link actions.
class CaptureCardTriageButton extends StatelessWidget {
  const CaptureCardTriageButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.color,
    required this.onTap,
  });

  final IconData icon;
  final String tooltip;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(4),
            child: Icon(icon, size: 14, color: color),
          ),
        ),
      ),
    );
  }
}
