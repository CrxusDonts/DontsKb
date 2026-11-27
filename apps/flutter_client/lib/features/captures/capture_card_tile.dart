// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Warm Editorial capture card with kind-specific layouts (quote accent bar,
/// link 36px site badge + domain, 1–4 image thumbnail grid, crisp multi-line
/// note prose), hover-revealed triage bar (110ms fade), and multi-select toggle.
class CaptureCardTile extends StatefulWidget {
  const CaptureCardTile({
    super.key,
    required this.item,
    required this.opened,
    required this.multiSelected,
    required this.selectionMode,
    required this.busy,
    required this.loadAsset,
    required this.onTap,
    required this.onToggleSelect,
    required this.onAction,
    required this.onOpenLink,
    required this.onOpenDocument,
    required this.onFilterTag,
    required this.onRemoveTag,
  });

  final Map<String, dynamic> item;
  final bool opened;
  final bool multiSelected;
  final bool selectionMode;
  final bool busy;
  final CaptureImageLoader loadAsset;
  final VoidCallback onTap;
  final VoidCallback onToggleSelect;
  final ValueChanged<CaptureCardAction> onAction;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onOpenDocument;
  final ValueChanged<String> onFilterTag;
  final ValueChanged<String> onRemoveTag;

  @override
  State<CaptureCardTile> createState() => _CaptureCardTileState();
}

class _CaptureCardTileState extends State<CaptureCardTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final item = widget.item;
    final id = item['id'] as String;
    final kind = item['kind'] as String? ?? 'note';
    final trashed = item['trashedAt'] != null;
    final pinned = item['pinned'] == true;
    final archived = item['archived'] == true;
    final cover = captureSnapshotCover(item);
    final cardImages = switch (kind) {
      'image' || 'note' => captureImageAssets(item['assets']),
      'link' when cover != null => [cover],
      _ => <CaptureImageAsset>[],
    };
    final title = captureDisplayTitle(item);
    final raw = (item['rawText'] as String? ?? '').trim();
    final source = captureHttpUri(item['sourceUrl']);
    final site = captureSourceHost(item);
    final snapshot = item['snapshot'] as Map?;
    final enrichment = item['enrichment'] as Map?;
    final latestEntry =
        ((item['latestEntry'] as Map?)?['body'] as String? ?? '').trim();
    final entryCount = item['entryCount'] as int? ?? 0;
    final tags = (item['tags'] as List? ?? []).whereType<Map>().toList();
    final linkedDocs = captureLinkedDocuments(item);

    final excerpts = switch (kind) {
      'link' => [enrichment?['summary'], snapshot?['description'], raw],
      'image' => [raw, enrichment?['imageCaption'], enrichment?['summary']],
      _ => [raw, enrichment?['summary']],
    };
    final excerpt = excerpts
        .whereType<String>()
        .map((value) => value.trim())
        .where(
          (value) =>
              value.isNotEmpty && value != title && value != item['sourceUrl'],
        )
        .firstOrNull;

    final statusPills = <({String label, KbStatusTone tone})>[
      if (kind == 'link') ...[
        if (snapshot?['status'] == 'pending')
          (label: '正在生成快照', tone: KbStatusTone.primary),
        if (snapshot?['status'] == 'failed')
          (label: '快照抓取失败', tone: KbStatusTone.danger),
        if (snapshot?['hasReadableContent'] == true)
          (label: '站内可读', tone: KbStatusTone.success),
      ],
      if (enrichment?['status'] == 'pending')
        (label: '正在理解', tone: KbStatusTone.primary),
      if (enrichment?['status'] == 'failed')
        (label: '理解失败', tone: KbStatusTone.danger),
    ];

    final bg = widget.opened
        ? kb.tint
        : widget.multiSelected
        ? kb.tint.withValues(alpha: 0.65)
        : kb.surface;
    final pending = captureIsPending(item);
    final shadows = <BoxShadow>[
      ...(_hovered || widget.opened ? kb.shadowSurface : kb.shadowCard),
      if (widget.opened || widget.multiSelected)
        BoxShadow(
          color: kb.primary.withValues(alpha: 0.35),
          blurRadius: 0,
          spreadRadius: 1.5,
        ),
    ];

    final showSelectToggle =
        _hovered || widget.selectionMode || widget.multiSelected;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusCard,
            boxShadow: shadows,
          ),
          clipBehavior: Clip.antiAlias,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (cardImages.isNotEmpty) ...[
                    CaptureCardImages(
                      assets: cardImages,
                      load: widget.loadAsset,
                      label: title,
                      fallbackRatio: cover == null ? 4 / 3 : 16 / 9,
                    ),
                    const SizedBox(height: 12),
                  ],
                  _cardHeader(
                    context,
                    id: id,
                    kind: kind,
                    site: site,
                    source: source,
                    pinned: pinned,
                    pending: pending,
                    archived: archived,
                    trashed: trashed,
                    showSelectToggle: showSelectToggle,
                  ),
                  const SizedBox(height: 10),
                  _cardBody(
                    context,
                    kind: kind,
                    title: title,
                    site: site,
                    excerpt: excerpt,
                  ),
                  if (statusPills.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        for (final pill in statusPills)
                          KbStatusPill(
                            label: pill.label,
                            tone: pill.tone,
                            showDot: true,
                          ),
                      ],
                    ),
                  ],
                  if (latestEntry.isNotEmpty || entryCount > 0) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 7,
                      ),
                      decoration: BoxDecoration(
                        color: kb.subtle.withValues(alpha: 0.72),
                        borderRadius: kb.borderRadiusControl,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Icon(
                              LucideIcons.messageSquareText,
                              size: 13,
                              color: kb.fgFaint,
                            ),
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              latestEntry.isNotEmpty
                                  ? latestEntry
                                  : '$entryCount 条追记',
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                height: 1.5,
                                color: kb.fgMuted,
                              ),
                            ),
                          ),
                          if (latestEntry.isNotEmpty && entryCount > 1) ...[
                            const SizedBox(width: 6),
                            Text(
                              '$entryCount 条',
                              style: kb.uiTextStyle(
                                fontSize: 11,
                                color: kb.fgFaint,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                  if (linkedDocs.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        for (final doc in linkedDocs.take(3))
                          CaptureTagChip(
                            label: doc.title,
                            prefix: '',
                            active: true,
                            onTap: () => widget.onOpenDocument(doc.id),
                          ),
                      ],
                    ),
                  ],
                  if (tags.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      runSpacing: 5,
                      children: [
                        for (final tag in tags.take(6))
                          CaptureTagChip(
                            label: tag['name'] as String,
                            suggested: tag['origin'] == 'ai',
                            deleteTooltip: '移除标签 ${tag['name']}',
                            onTap: () =>
                                widget.onFilterTag(tag['name'] as String),
                            onDelete: !trashed && !widget.busy
                                ? () =>
                                      widget.onRemoveTag(tag['name'] as String)
                                : null,
                          ),
                        if (tags.length > 6)
                          Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 4,
                              vertical: 3,
                            ),
                            child: Text(
                              '+${tags.length - 6}',
                              style: kb.uiTextStyle(
                                fontSize: 11.5,
                                color: kb.fgFaint,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _cardHeader(
    BuildContext context, {
    required String id,
    required String kind,
    required String? site,
    required Uri? source,
    required bool pinned,
    required bool pending,
    required bool archived,
    required bool trashed,
    required bool showSelectToggle,
  }) {
    final kb = context.kb;
    final kindLabel = captureKindLabel(kind);
    return Row(
      children: [
        SizedBox(
          width: 16,
          height: 16,
          child: showSelectToggle
              ? Tooltip(
                  message: widget.multiSelected ? '取消选择' : '选择卡片',
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    child: GestureDetector(
                      key: ValueKey('capture-card-select-$id'),
                      behavior: HitTestBehavior.opaque,
                      onTap: widget.onToggleSelect,
                      child: Center(
                        child: Icon(
                          widget.multiSelected
                              ? LucideIcons.squareCheck
                              : LucideIcons.square,
                          size: 15,
                          color: widget.multiSelected ? kb.primary : kb.fgFaint,
                        ),
                      ),
                    ),
                  ),
                )
              : Center(
                  child: Icon(
                    captureKindIcon(kind),
                    size: 13.5,
                    color: kb.fgFaint,
                  ),
                ),
        ),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            kind == 'link' && site != null ? '$kindLabel · $site' : kindLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w500,
              color: kb.fgFaint,
            ),
          ),
        ),
        IgnorePointer(
          ignoring: !(_hovered && !widget.busy),
          child: AnimatedOpacity(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            opacity: _hovered && !widget.busy ? 1 : 0,
            child: _hovered && !widget.busy
                ? Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (!trashed) ...[
                        _triageIconButton(
                          context,
                          icon: pinned ? LucideIcons.pinOff : LucideIcons.pin,
                          tooltip: pinned ? '取消置顶' : '置顶',
                          color: pinned ? kb.primary : kb.fgMuted,
                          onTap: () => widget.onAction(CaptureCardAction.pin),
                        ),
                        _triageIconButton(
                          context,
                          icon: archived
                              ? LucideIcons.archiveRestore
                              : LucideIcons.archive,
                          tooltip: archived ? '取消归档' : '归档',
                          color: kb.fgMuted,
                          onTap: () =>
                              widget.onAction(CaptureCardAction.archive),
                        ),
                        _triageIconButton(
                          context,
                          icon: LucideIcons.trash2,
                          tooltip: '移到回收站',
                          color: kb.fgMuted,
                          onTap: () => widget.onAction(CaptureCardAction.trash),
                        ),
                      ] else
                        _triageIconButton(
                          context,
                          icon: LucideIcons.rotateCcw,
                          tooltip: '恢复',
                          color: kb.fgMuted,
                          onTap: () =>
                              widget.onAction(CaptureCardAction.restore),
                        ),
                    ],
                  )
                : const SizedBox.shrink(),
          ),
        ),
        if (kind == 'link' && source != null)
          _triageIconButton(
            context,
            icon: LucideIcons.externalLink,
            tooltip: '打开原始链接',
            color: kb.fgMuted,
            onTap: () => widget.onOpenLink(source),
          ),
        if (pending && !_hovered)
          Padding(
            padding: const EdgeInsets.only(right: 6),
            child: Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(
                color: kb.accent,
                shape: BoxShape.circle,
              ),
            ),
          ),
        if (pinned && !_hovered)
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Icon(LucideIcons.pin, size: 13, color: kb.primary),
          ),
        PopupMenuButton<CaptureCardAction>(
          key: ValueKey('capture-card-actions-$id'),
          tooltip: '卡片操作',
          enabled: !widget.busy,
          padding: EdgeInsets.zero,
          constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
          color: kb.surface,
          surfaceTintColor: Colors.transparent,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusSurface,
            side: BorderSide(color: kb.line.withValues(alpha: 0.7)),
          ),
          icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
          onSelected: widget.onAction,
          itemBuilder: (_) => [
            if (trashed) ...[
              PopupMenuItem(
                value: CaptureCardAction.restore,
                height: 34,
                child: Row(
                  children: [
                    Icon(LucideIcons.rotateCcw, size: 14, color: kb.fgMuted),
                    const SizedBox(width: 8),
                    Text('恢复', style: kb.uiTextStyle(fontSize: 13)),
                  ],
                ),
              ),
              PopupMenuItem(
                value: CaptureCardAction.delete,
                height: 34,
                child: Row(
                  children: [
                    Icon(LucideIcons.trash2, size: 14, color: kb.danger),
                    const SizedBox(width: 8),
                    Text(
                      '永久删除',
                      style: kb.uiTextStyle(fontSize: 13, color: kb.danger),
                    ),
                  ],
                ),
              ),
            ] else ...[
              PopupMenuItem(
                value: CaptureCardAction.pin,
                height: 34,
                child: Row(
                  children: [
                    Icon(
                      pinned ? LucideIcons.pinOff : LucideIcons.pin,
                      size: 14,
                      color: kb.fgMuted,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      pinned ? '取消置顶' : '置顶',
                      style: kb.uiTextStyle(fontSize: 13),
                    ),
                  ],
                ),
              ),
              PopupMenuItem(
                value: CaptureCardAction.archive,
                height: 34,
                child: Row(
                  children: [
                    Icon(
                      archived
                          ? LucideIcons.archiveRestore
                          : LucideIcons.archive,
                      size: 14,
                      color: kb.fgMuted,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      archived ? '取消归档' : '归档',
                      style: kb.uiTextStyle(fontSize: 13),
                    ),
                  ],
                ),
              ),
              PopupMenuItem(
                value: CaptureCardAction.trash,
                height: 34,
                child: Row(
                  children: [
                    Icon(LucideIcons.trash2, size: 14, color: kb.danger),
                    const SizedBox(width: 8),
                    Text(
                      '移到回收站',
                      style: kb.uiTextStyle(fontSize: 13, color: kb.danger),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ],
    );
  }

  Widget _triageIconButton(
    BuildContext context, {
    required IconData icon,
    required String tooltip,
    required Color color,
    required VoidCallback onTap,
  }) {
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

  Widget _cardBody(
    BuildContext context, {
    required String kind,
    required String title,
    required String? site,
    required String? excerpt,
  }) {
    final kb = context.kb;

    if (kind == 'quote') {
      return Container(
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: kb.accent, width: 2.5)),
        ),
        padding: const EdgeInsets.only(left: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.serifTextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w500,
                height: 1.65,
                color: kb.fg,
              ),
            ),
            if (excerpt != null) ...[
              const SizedBox(height: 5),
              Text(
                excerpt,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  height: 1.55,
                  color: kb.fgMuted,
                ),
              ),
            ],
          ],
        ),
      );
    }

    if (kind == 'link') {
      final badgeLetter = (site ?? title).trim().isNotEmpty
          ? (site ?? title).trim().characters.first.toUpperCase()
          : '';
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: kb.subtle,
                  borderRadius: kb.borderRadiusControl,
                ),
                alignment: Alignment.center,
                child: badgeLetter.isNotEmpty
                    ? Text(
                        badgeLetter,
                        style: kb.uiTextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: kb.primary,
                        ),
                      )
                    : Icon(LucideIcons.globe, size: 16, color: kb.fgMuted),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: kb.serifTextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        height: 1.4,
                        color: kb.fg,
                      ),
                    ),
                    if (site != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        site,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgFaint,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          if (excerpt != null) ...[
            const SizedBox(height: 8),
            Text(
              excerpt,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                height: 1.55,
                color: kb.fgMuted,
              ),
            ),
          ],
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          maxLines: kind == 'note' ? 3 : 2,
          overflow: TextOverflow.ellipsis,
          style: kb.serifTextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            height: 1.42,
            color: kb.fg,
          ),
        ),
        if (excerpt != null) ...[
          const SizedBox(height: 6),
          Text(
            excerpt,
            maxLines: kind == 'note' ? 4 : 3,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(fontSize: 13, height: 1.6, color: kb.fgMuted),
          ),
        ],
      ],
    );
  }
}
