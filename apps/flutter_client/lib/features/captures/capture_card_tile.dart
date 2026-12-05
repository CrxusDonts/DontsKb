// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Native frosted-glass capture card (or grouped list row on compact mobile)
/// with kind-specific layouts, bare monochrome glyphs, hover-revealed triage
/// bar, and multi-select toggle.
class CaptureCardTile extends StatefulWidget {
  const CaptureCardTile({
    super.key,
    required this.item,
    required this.opened,
    required this.multiSelected,
    required this.selectionMode,
    required this.busy,
    required this.loadAsset,
    this.peekAsset,
    required this.onTap,
    required this.onToggleSelect,
    required this.onAction,
    required this.onOpenLink,
    required this.onFilterTag,
    required this.onRemoveTag,
    this.groupedRow = false,
  });

  final Map<String, dynamic> item;
  final bool opened;
  final bool multiSelected;
  final bool selectionMode;
  final bool busy;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final VoidCallback onTap;
  final VoidCallback onToggleSelect;
  final ValueChanged<CaptureCardAction> onAction;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onFilterTag;
  final ValueChanged<String> onRemoveTag;
  final bool groupedRow;

  @override
  State<CaptureCardTile> createState() => _CaptureCardTileState();
}

class _CaptureCardTileState extends State<CaptureCardTile> {
  bool _hovered = false;
  bool _pressed = false;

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

    final summary = captureEnrichmentSummary(item);
    final excerpts = switch (kind) {
      'link' => [captureBookmarkDescription(item), summary, raw],
      'image' => [raw, enrichment?['imageCaption'], summary],
      _ => [raw, summary],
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
        (label: '正在生成摘要', tone: KbStatusTone.primary),
      if (enrichment?['status'] == 'failed')
        (label: '摘要生成失败', tone: KbStatusTone.danger),
    ];

    final pending = captureIsPending(item);
    final showSelectToggle =
        _hovered || widget.selectionMode || widget.multiSelected;

    if (widget.groupedRow) {
      return _buildGroupedRow(
        context,
        id: id,
        kind: kind,
        title: title,
        site: site,
        excerpt: excerpt,
        source: source,
        cover: cover,
        cardImages: cardImages,
        statusPills: statusPills,
        latestEntry: latestEntry,
        entryCount: entryCount,
        tags: tags,
        pinned: pinned,
        pending: pending,
        archived: archived,
        trashed: trashed,
      );
    }

    final reduced = KbMotion.isReduced(context);
    final content = GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => setState(() => _pressed = true),
      onTapUp: (_) => setState(() => _pressed = false),
      onTapCancel: () => setState(() => _pressed = false),
      onTap: widget.onTap,
      onLongPress: widget.busy ? null : widget.onToggleSelect,
      child: AnimatedContainer(
        duration: KbMotion.overlayOf(context),
        curve: KbMotion.curve,
        color: widget.opened || widget.multiSelected
            ? kb.well.withValues(alpha: widget.opened ? 0.85 : 0.65)
            : Colors.transparent,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (cardImages.isNotEmpty) ...[
                CaptureCardImages(
                  assets: cardImages,
                  load: widget.loadAsset,
                  peek: widget.peekAsset,
                  label: title,
                  fallbackRatio: cover == null ? 4 / 3 : 16 / 9,
                ),
                const SizedBox(height: 12),
              ],
              _cardHeader(
                context,
                id: id,
                kind: kind,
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
                _entryPreview(context, latestEntry, entryCount),
              ],
              if (tags.isNotEmpty) ...[
                const SizedBox(height: 10),
                _tagWrap(context, tags, trashed: trashed),
              ],
            ],
          ),
        ),
      ),
    );

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() {
          _hovered = false;
          _pressed = false;
        }),
        child: AnimatedScale(
          scale: _pressed && !reduced ? 0.985 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusPanel,
              boxShadow: widget.opened || widget.multiSelected
                  ? <BoxShadow>[
                      BoxShadow(
                        color: (widget.opened ? kb.amber : kb.ink).withValues(
                          alpha: widget.opened ? 0.38 : 0.22,
                        ),
                        blurRadius: 0,
                        spreadRadius: 1.5,
                      ),
                    ]
                  : _hovered
                  ? <BoxShadow>[
                      BoxShadow(
                        color: kb.hairline.withValues(alpha: 0.9),
                        blurRadius: 0,
                        spreadRadius: 0.5,
                      ),
                    ]
                  : const <BoxShadow>[],
            ),
            child: KbGlassPanel(
              radius: kb.radiusPanel,
              material: _hovered || widget.opened
                  ? KbGlassMaterial.chrome
                  : KbGlassMaterial.glass,
              child: content,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildGroupedRow(
    BuildContext context, {
    required String id,
    required String kind,
    required String title,
    required String? site,
    required String? excerpt,
    required Uri? source,
    required CaptureImageAsset? cover,
    required List<CaptureImageAsset> cardImages,
    required List<({String label, KbStatusTone tone})> statusPills,
    required String latestEntry,
    required int entryCount,
    required List<Map> tags,
    required bool pinned,
    required bool pending,
    required bool archived,
    required bool trashed,
  }) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final showCheckbox = widget.selectionMode || widget.multiSelected;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() {
        _hovered = false;
        _pressed = false;
      }),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _pressed = true),
        onTapUp: (_) => setState(() => _pressed = false),
        onTapCancel: () => setState(() => _pressed = false),
        onTap: widget.onTap,
        onLongPress: widget.busy ? null : widget.onToggleSelect,
        child: AnimatedScale(
          scale: _pressed && !reduced ? 0.985 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            color: widget.opened || widget.multiSelected
                ? kb.well.withValues(alpha: 0.72)
                : _hovered || _pressed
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
                                key: ValueKey('capture-card-select-$id'),
                                behavior: HitTestBehavior.opaque,
                                onTap: widget.onToggleSelect,
                                child: Icon(
                                  widget.multiSelected
                                      ? LucideIcons.squareCheck
                                      : LucideIcons.square,
                                  size: 18,
                                  color: widget.multiSelected
                                      ? kb.ink
                                      : kb.ink3,
                                ),
                              )
                            : Icon(
                                captureKindIcon(kind),
                                size: 18,
                                color: pinned ? kb.amber : kb.ink2,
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
                                    title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.uiTextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w600,
                                      height: 1.35,
                                      color: kb.ink,
                                    ),
                                  ),
                                  if (site != null && site != title) ...[
                                    const SizedBox(height: 2),
                                    Text(
                                      site,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        color: kb.ink3,
                                      ),
                                    ),
                                  ],
                                  if (excerpt != null) ...[
                                    const SizedBox(height: 4),
                                    if (kind == 'quote')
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
                                          excerpt,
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
                                        excerpt,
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
                                if (pending)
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
                                if (kind == 'link' && source != null)
                                  _triageIconButton(
                                    context,
                                    icon: LucideIcons.externalLink,
                                    tooltip: '打开原始链接',
                                    color: kb.ink2,
                                    onTap: () => widget.onOpenLink(source),
                                  ),
                                _actionsMenu(
                                  context,
                                  id: id,
                                  pinned: pinned,
                                  archived: archived,
                                  trashed: trashed,
                                ),
                              ],
                            ),
                          ],
                        ),
                        if (cardImages.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          CaptureCardImages(
                            assets: cardImages,
                            load: widget.loadAsset,
                            peek: widget.peekAsset,
                            label: title,
                            fallbackRatio: cover == null ? 4 / 3 : 16 / 9,
                          ),
                        ],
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
                          const SizedBox(height: 8),
                          _entryPreview(context, latestEntry, entryCount),
                        ],
                        if (tags.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          _tagWrap(context, tags, trashed: trashed),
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

  Widget _entryPreview(
    BuildContext context,
    String latestEntry,
    int entryCount,
  ) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.72),
        borderRadius: kb.borderRadiusRibbon,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(
              LucideIcons.messageSquareText,
              size: 13,
              color: kb.ink3,
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              latestEntry.isNotEmpty ? latestEntry : '$entryCount 条追记',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                height: 1.5,
                color: kb.ink2,
              ),
            ),
          ),
          if (latestEntry.isNotEmpty && entryCount > 1) ...[
            const SizedBox(width: 6),
            Text(
              '$entryCount 条',
              style: kb.tabularTextStyle(fontSize: 11, color: kb.ink3),
            ),
          ],
        ],
      ),
    );
  }

  Widget _tagWrap(
    BuildContext context,
    List<Map> tags, {
    required bool trashed,
  }) {
    final kb = context.kb;
    return Wrap(
      spacing: 6,
      runSpacing: 5,
      children: [
        for (final tag in tags.take(6))
          CaptureTagChip(
            label: tag['name'] as String,
            suggested: tag['origin'] == 'ai',
            deleteTooltip: '移除标签 ${tag['name']}',
            onTap: () => widget.onFilterTag(tag['name'] as String),
            onDelete: !trashed && !widget.busy
                ? () => widget.onRemoveTag(tag['name'] as String)
                : null,
          ),
        if (tags.length > 6)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 3),
            child: Text(
              '+${tags.length - 6}',
              style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink3),
            ),
          ),
      ],
    );
  }

  Widget _actionsMenu(
    BuildContext context, {
    required String id,
    required bool pinned,
    required bool archived,
    required bool trashed,
  }) {
    final kb = context.kb;
    return PopupMenuButton<CaptureCardAction>(
      key: ValueKey('capture-card-actions-$id'),
      tooltip: '卡片操作',
      enabled: !widget.busy,
      padding: EdgeInsets.zero,
      style: IconButton.styleFrom(
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        minimumSize: const Size(26, 26),
        padding: EdgeInsets.zero,
      ),
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.ink2),
      onSelected: widget.onAction,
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

  Widget _cardHeader(
    BuildContext context, {
    required String id,
    required String kind,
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
                          color: widget.multiSelected ? kb.ink : kb.ink3,
                        ),
                      ),
                    ),
                  ),
                )
              : Center(
                  child: Icon(captureKindIcon(kind), size: 14, color: kb.ink2),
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
                          color: pinned ? kb.amber : kb.ink2,
                          onTap: () => widget.onAction(CaptureCardAction.pin),
                        ),
                        _triageIconButton(
                          context,
                          icon: archived
                              ? LucideIcons.archiveRestore
                              : LucideIcons.archive,
                          tooltip: archived ? '取消归档' : '归档',
                          color: kb.ink2,
                          onTap: () =>
                              widget.onAction(CaptureCardAction.archive),
                        ),
                        _triageIconButton(
                          context,
                          icon: LucideIcons.trash2,
                          tooltip: '移到回收站',
                          color: kb.ink2,
                          onTap: () => widget.onAction(CaptureCardAction.trash),
                        ),
                      ] else
                        _triageIconButton(
                          context,
                          icon: LucideIcons.rotateCcw,
                          tooltip: '恢复',
                          color: kb.ink2,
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
            color: kb.ink2,
            onTap: () => widget.onOpenLink(source),
          ),
        if (pending && !_hovered)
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
        if (pinned && !_hovered)
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Icon(LucideIcons.pin, size: 13, color: kb.amber),
          ),
        _actionsMenu(
          context,
          id: id,
          pinned: pinned,
          archived: archived,
          trashed: trashed,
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
          border: Border(left: BorderSide(color: kb.amber, width: 2.5)),
        ),
        padding: const EdgeInsets.only(left: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w500,
                height: 1.6,
                color: kb.ink,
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
                  color: kb.ink2,
                ),
              ),
            ],
          ],
        ),
      );
    }

    if (kind == 'link') {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              height: 1.4,
              color: kb.ink,
            ),
          ),
          if (site != null && site != title) ...[
            const SizedBox(height: 3),
            Text(
              site,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink3),
            ),
          ],
          if (excerpt != null) ...[
            const SizedBox(height: 8),
            Text(
              excerpt,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 13, height: 1.55, color: kb.ink2),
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
          style: kb.uiTextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            height: 1.42,
            color: kb.ink,
          ),
        ),
        if (excerpt != null) ...[
          const SizedBox(height: 6),
          Text(
            excerpt,
            maxLines: kind == 'note' ? 4 : 3,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(fontSize: 13, height: 1.6, color: kb.ink2),
          ),
        ],
      ],
    );
  }
}
