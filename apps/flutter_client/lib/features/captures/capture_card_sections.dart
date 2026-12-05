// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

typedef CaptureStatusPillData = ({String label, KbStatusTone tone});

/// Pre-extracted display data shared between desktop capture cards and mobile
/// grouped rows.
@immutable
class CaptureCardViewData {
  const CaptureCardViewData({
    required this.id,
    required this.kind,
    required this.title,
    required this.site,
    required this.excerpt,
    required this.source,
    required this.cover,
    required this.cardImages,
    required this.statusPills,
    required this.latestEntry,
    required this.entryCount,
    required this.tags,
    required this.pinned,
    required this.pending,
    required this.archived,
    required this.trashed,
  });

  factory CaptureCardViewData.fromItem(Map<String, dynamic> item) {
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
        .map(kbNonEmptyString)
        .nonNulls
        .where((value) => value != title && value != item['sourceUrl'])
        .firstOrNull;

    final statusPills = <CaptureStatusPillData>[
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

    return CaptureCardViewData(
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
      pending: captureIsPending(item),
      archived: archived,
      trashed: trashed,
    );
  }

  final String id;
  final String kind;
  final String title;
  final String? site;
  final String? excerpt;
  final Uri? source;
  final CaptureImageAsset? cover;
  final List<CaptureImageAsset> cardImages;
  final List<CaptureStatusPillData> statusPills;
  final String latestEntry;
  final int entryCount;
  final List<Map> tags;
  final bool pinned;
  final bool pending;
  final bool archived;
  final bool trashed;
}

class CaptureCardBody extends StatelessWidget {
  const CaptureCardBody({super.key, required this.data});

  final CaptureCardViewData data;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;

    if (data.kind == 'quote') {
      return Container(
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: kb.amber, width: 2.5)),
        ),
        padding: const EdgeInsets.only(left: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              data.title,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w500,
                height: 1.6,
                color: kb.ink,
              ),
            ),
            if (data.excerpt != null) ...[
              const SizedBox(height: 5),
              Text(
                data.excerpt!,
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

    if (data.kind == 'link') {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            data.title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              height: 1.4,
              color: kb.ink,
            ),
          ),
          if (data.site != null && data.site != data.title) ...[
            const SizedBox(height: 3),
            Text(
              data.site!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink3),
            ),
          ],
          if (data.excerpt != null) ...[
            const SizedBox(height: 8),
            Text(
              data.excerpt!,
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
          data.title,
          maxLines: data.kind == 'note' ? 3 : 2,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            height: 1.42,
            color: kb.ink,
          ),
        ),
        if (data.excerpt != null) ...[
          const SizedBox(height: 6),
          Text(
            data.excerpt!,
            maxLines: data.kind == 'note' ? 4 : 3,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(fontSize: 13, height: 1.6, color: kb.ink2),
          ),
        ],
      ],
    );
  }
}

class CaptureCardEntryPreview extends StatelessWidget {
  const CaptureCardEntryPreview({
    super.key,
    required this.latestEntry,
    required this.entryCount,
  });

  final String latestEntry;
  final int entryCount;

  @override
  Widget build(BuildContext context) {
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
}

class CaptureCardTagWrap extends StatelessWidget {
  const CaptureCardTagWrap({
    super.key,
    required this.tags,
    required this.trashed,
    required this.busy,
    required this.onFilterTag,
    required this.onRemoveTag,
  });

  final List<Map> tags;
  final bool trashed;
  final bool busy;
  final ValueChanged<String> onFilterTag;
  final ValueChanged<String> onRemoveTag;

  @override
  Widget build(BuildContext context) {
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
            onTap: () => onFilterTag(tag['name'] as String),
            onDelete: !trashed && !busy
                ? () => onRemoveTag(tag['name'] as String)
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
}
