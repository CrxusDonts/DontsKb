// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_card_header.dart';
import 'capture_card_sections.dart';
import 'capture_images.dart';
import 'capture_models.dart';

/// Compact mobile grouped list row layout for [CaptureCardTile].
class CaptureCardGroupedRow extends StatelessWidget {
  const CaptureCardGroupedRow({
    super.key,
    required this.data,
    required this.opened,
    required this.multiSelected,
    required this.selectionMode,
    required this.busy,
    required this.hovered,
    required this.pressed,
    required this.loadAsset,
    this.peekAsset,
    required this.onHoverChanged,
    required this.onPressedChanged,
    required this.onTap,
    required this.onToggleSelect,
    required this.onAction,
    required this.onOpenLink,
    required this.onFilterTag,
    required this.onRemoveTag,
  });

  final CaptureCardViewData data;
  final bool opened;
  final bool multiSelected;
  final bool selectionMode;
  final bool busy;
  final bool hovered;
  final bool pressed;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<bool> onHoverChanged;
  final ValueChanged<bool> onPressedChanged;
  final VoidCallback onTap;
  final VoidCallback onToggleSelect;
  final ValueChanged<CaptureCardAction> onAction;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onFilterTag;
  final ValueChanged<String> onRemoveTag;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final showCheckbox = selectionMode || multiSelected;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => onHoverChanged(true),
      onExit: (_) {
        onHoverChanged(false);
        onPressedChanged(false);
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => onPressedChanged(true),
        onTapUp: (_) => onPressedChanged(false),
        onTapCancel: () => onPressedChanged(false),
        onTap: onTap,
        onLongPress: busy ? null : onToggleSelect,
        child: AnimatedScale(
          scale: pressed && !reduced ? 0.985 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            color: opened || multiSelected
                ? kb.well.withValues(alpha: 0.72)
                : hovered || pressed
                ? kb.hover
                : Colors.transparent,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 13, 10, 13),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: SizedBox(
                      width: 28,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: showCheckbox
                            ? GestureDetector(
                                key: ValueKey('capture-card-select-${data.id}'),
                                behavior: HitTestBehavior.opaque,
                                onTap: onToggleSelect,
                                child: Icon(
                                  multiSelected
                                      ? LucideIcons.squareCheck
                                      : LucideIcons.square,
                                  size: 18,
                                  color: multiSelected ? kb.ink : kb.ink3,
                                ),
                              )
                            : Icon(
                                captureKindIcon(data.kind),
                                size: 18,
                                color: data.pinned ? kb.amber : kb.ink2,
                              ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    data.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.uiTextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w600,
                                      height: 1.35,
                                      color: kb.ink,
                                    ),
                                  ),
                                  if (data.site != null &&
                                      data.site != data.title) ...[
                                    const SizedBox(height: 2),
                                    Text(
                                      data.site!,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        color: kb.ink3,
                                      ),
                                    ),
                                  ],
                                  if (data.excerpt != null) ...[
                                    const SizedBox(height: 4),
                                    if (data.kind == 'quote')
                                      Container(
                                        decoration: BoxDecoration(
                                          border: Border(
                                            left: BorderSide(
                                              color: kb.amber,
                                              width: 2,
                                            ),
                                          ),
                                        ),
                                        padding: const EdgeInsets.only(
                                          left: 10,
                                        ),
                                        child: Text(
                                          data.excerpt!,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: kb.uiTextStyle(
                                            fontSize: 13,
                                            height: 1.5,
                                            color: kb.ink2,
                                          ),
                                        ),
                                      )
                                    else
                                      Text(
                                        data.excerpt!,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: kb.uiTextStyle(
                                          fontSize: 13,
                                          height: 1.5,
                                          color: kb.ink2,
                                        ),
                                      ),
                                  ],
                                ],
                              ),
                            ),
                            const SizedBox(width: 4),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                if (data.pending)
                                  Padding(
                                    padding: const EdgeInsets.only(right: 4),
                                    child: Container(
                                      width: 7,
                                      height: 7,
                                      decoration: BoxDecoration(
                                        color: kb.amber,
                                        shape: BoxShape.circle,
                                      ),
                                    ),
                                  ),
                                if (data.kind == 'link' && data.source != null)
                                  CaptureCardTriageButton(
                                    icon: LucideIcons.externalLink,
                                    tooltip: '打开原始链接',
                                    color: kb.ink2,
                                    onTap: () => onOpenLink(data.source!),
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
                            ),
                          ],
                        ),
                        if (data.cardImages.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          CaptureCardImages(
                            assets: data.cardImages,
                            load: loadAsset,
                            peek: peekAsset,
                            label: data.title,
                            fallbackRatio: data.cover == null ? 4 / 3 : 16 / 9,
                          ),
                        ],
                        if (data.statusPills.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: [
                              for (final pill in data.statusPills)
                                KbStatusPill(
                                  label: pill.label,
                                  tone: pill.tone,
                                  showDot: true,
                                ),
                            ],
                          ),
                        ],
                        if (data.latestEntry.isNotEmpty ||
                            data.entryCount > 0) ...[
                          const SizedBox(height: 8),
                          CaptureCardEntryPreview(
                            latestEntry: data.latestEntry,
                            entryCount: data.entryCount,
                          ),
                        ],
                        if (data.tags.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          CaptureCardTagWrap(
                            tags: data.tags,
                            trashed: data.trashed,
                            busy: busy,
                            onFilterTag: onFilterTag,
                            onRemoveTag: onRemoveTag,
                          ),
                        ],
                      ],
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
