// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_attachments.dart';
import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_widgets.dart';

/// Combined webpage snapshot and AI enrichment status/summary card.
class CaptureDetailMetadataCard extends StatelessWidget {
  const CaptureDetailMetadataCard({
    super.key,
    required this.card,
    required this.trashed,
    required this.busy,
    required this.linkReader,
    required this.snapshot,
    required this.snapshotCover,
    required this.imageTitle,
    required this.enrichment,
    required this.loadAsset,
    this.peekAsset,
    required this.onRetryAsset,
    required this.onRefreshSnapshot,
    required this.onReEnrich,
  });

  final Map<String, dynamic> card;
  final bool trashed;
  final bool busy;
  final bool linkReader;
  final Map? snapshot;
  final CaptureImageAsset? snapshotCover;
  final String imageTitle;
  final Map? enrichment;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<String> onRetryAsset;
  final VoidCallback onRefreshSnapshot;
  final VoidCallback onReEnrich;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final showSnapshot =
        snapshot != null || (!trashed && card['sourceUrl'] != null);
    final showEnrichment = enrichment != null || !trashed;
    final snapTitle = snapshot?['title'] as String?;
    final snapDesc = snapshot?['description'] as String?;
    final summary = captureEnrichmentSummary(card);
    final basisLabel = switch (enrichment?['basis']) {
      'page_text' => '网页正文',
      'page_description' => '网页简介',
      'user_content' => '收集内容',
      'image' => '图片',
      'web_lookup' => '联网资料',
      _ => null,
    };
    final insufficientMaterial =
        enrichment?['status'] == 'skipped' &&
        enrichment?['errorCode'] == 'insufficient_material';

    return Container(
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (showSnapshot)
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.globe, size: 14, color: kb.fgMuted),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          snapshot != null
                              ? '网页快照：${_captureBackendStatusLabel(snapshot!['status'])}'
                              : '网页快照',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      if (!trashed && card['sourceUrl'] != null)
                        CaptureActionButton(
                          label: '重新抓取',
                          icon: LucideIcons.refreshCw,
                          compact: true,
                          onPressed: busy ? null : onRefreshSnapshot,
                        ),
                    ],
                  ),
                  if (!linkReader && snapshotCover != null) ...[
                    const SizedBox(height: 10),
                    CaptureAttachmentView(
                      asset: snapshotCover!,
                      label: '$imageTitle · 网页封面',
                      loadAsset: loadAsset,
                      peekAsset: peekAsset,
                      onRetryAsset: onRetryAsset,
                    ),
                  ],
                  if (!linkReader && kbNonEmptyString(snapTitle) != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      '网页标题',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                    ),
                    const SizedBox(height: 3),
                    SelectableText(
                      snapTitle!,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                        height: 1.5,
                        color: kb.fg,
                      ),
                    ),
                  ],
                  if (!linkReader && kbNonEmptyString(snapDesc) != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      '网页描述',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                    ),
                    const SizedBox(height: 3),
                    SelectableText(
                      snapDesc!,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.6,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          if (showSnapshot && showEnrichment)
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          if (showEnrichment)
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        LucideIcons.sparkles,
                        size: 14,
                        color: enrichment?['status'] == 'pending'
                            ? kb.amber
                            : kb.ink2,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          summary != null && basisLabel != null
                              ? 'AI 摘要 · 依据$basisLabel'
                              : enrichment == null
                              ? '暂无 AI 摘要'
                              : insufficientMaterial
                              ? 'AI 摘要：可用材料不足'
                              : 'AI 摘要：${_captureBackendStatusLabel(enrichment!['status'])}',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      if (!trashed)
                        CaptureActionButton(
                          label: '生成摘要',
                          icon: LucideIcons.sparkles,
                          compact: true,
                          onPressed: busy ? null : onReEnrich,
                        ),
                    ],
                  ),
                  if (summary != null) ...[
                    const SizedBox(height: 8),
                    SelectableText(
                      summary,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        height: 1.65,
                        color: kb.fg,
                      ),
                    ),
                  ],
                  if (enrichment?['status'] == 'ready' &&
                      enrichment?['imageCaption'] != null) ...[
                    const SizedBox(height: 6),
                    SelectableText(
                      '${enrichment!['imageCaption']}',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        height: 1.6,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

String _captureBackendStatusLabel(Object? raw) => switch (raw) {
  'ready' => '已就绪',
  'pending' => '处理中',
  'failed' => '失败',
  'skipped' => '已跳过',
  _ => '未知',
};
