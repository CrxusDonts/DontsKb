// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_attachments.dart';
import 'capture_detail_annotations.dart';
import 'capture_detail_chrome.dart';
import 'capture_detail_content.dart';
import 'capture_detail_metadata.dart';
import 'capture_images.dart';
import 'capture_models.dart';
import 'capture_repository.dart';

export 'capture_detail_chrome.dart' show CaptureDetailHeader;

/// Reading-first Native detail pane for a single capture card.
///
/// Features a calm reading view by default with a smooth
/// 180ms edit toggle for the title, `GptMarkdown` web reader inside
/// `SelectionArea`, structured snapshot & AI enrichment card, timeline-style
/// follow-up entries, and a fixed bottom action bar highlighting「用 Agent 整理」.
class CaptureDetailPane extends StatefulWidget {
  const CaptureDetailPane({
    super.key,
    required this.card,
    required this.busy,
    required this.entrySaving,
    this.promoting = false,
    required this.linkReader,
    required this.activeImageId,
    required this.titleController,
    required this.titleFocus,
    required this.titleDirty,
    required this.titleProblem,
    required this.titleConflict,
    required this.titleSaved,
    required this.titleSaving,
    required this.tagController,
    required this.tagFocus,
    required this.tagSuggestions,
    required this.entryController,
    required this.loadAsset,
    this.peekAsset,
    required this.onRetryAsset,
    required this.onSelectImage,
    required this.onToggleLinkReader,
    required this.onTitleChanged,
    required this.onCommitTitle,
    required this.onCancelTitleEdit,
    required this.onSaveTitle,
    required this.onReadLatestTitle,
    required this.onOpenLink,
    required this.onOpenAgent,
    required this.onPromote,
    required this.onCardAction,
    required this.onRefreshSnapshot,
    required this.onReEnrich,
    required this.onAddTag,
    required this.onRemoveTag,
    required this.onAddEntry,
    required this.onEditEntry,
    required this.onDeleteEntry,
    required this.onCopyCodeBlock,
  });

  final Map<String, dynamic> card;
  final bool busy;
  final bool entrySaving;
  final bool promoting;
  final bool linkReader;
  final String? activeImageId;
  final TextEditingController titleController;
  final FocusNode titleFocus;
  final bool titleDirty;
  final String? titleProblem;
  final bool titleConflict;
  final bool titleSaved;
  final bool titleSaving;
  final TextEditingController tagController;
  final FocusNode tagFocus;
  final List<CaptureTagSummary> tagSuggestions;
  final TextEditingController entryController;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<String> onRetryAsset;
  final ValueChanged<String> onSelectImage;
  final ValueChanged<bool> onToggleLinkReader;
  final VoidCallback onTitleChanged;
  final VoidCallback onCommitTitle;
  final VoidCallback onCancelTitleEdit;
  final VoidCallback onSaveTitle;
  final VoidCallback onReadLatestTitle;
  final ValueChanged<Uri> onOpenLink;
  final VoidCallback onOpenAgent;
  final VoidCallback onPromote;
  final ValueChanged<CaptureCardAction> onCardAction;
  final VoidCallback onRefreshSnapshot;
  final VoidCallback onReEnrich;
  final ValueChanged<String> onAddTag;
  final ValueChanged<String> onRemoveTag;
  final VoidCallback onAddEntry;
  final ValueChanged<Map> onEditEntry;
  final ValueChanged<String> onDeleteEntry;
  final ValueChanged<String> onCopyCodeBlock;

  @override
  State<CaptureDetailPane> createState() => _CaptureDetailPaneState();
}

class _CaptureDetailPaneState extends State<CaptureDetailPane> {
  bool _editingTitle = false;

  @override
  void didUpdateWidget(covariant CaptureDetailPane oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.card['id'] != widget.card['id']) {
      _editingTitle = false;
    } else if (_editingTitle &&
        widget.titleSaved &&
        !widget.titleDirty &&
        widget.titleProblem == null &&
        !widget.titleFocus.hasFocus) {
      _editingTitle = false;
    }
  }

  bool get _showTitleEditor =>
      widget.card['trashedAt'] == null &&
      (_editingTitle ||
          widget.titleDirty ||
          widget.titleConflict ||
          widget.titleProblem != null ||
          widget.titleSaving ||
          widget.titleFocus.hasFocus);

  void _enterTitleEdit() {
    setState(() => _editingTitle = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.titleFocus.requestFocus();
    });
  }

  void _cancelTitleEdit() {
    widget.onCancelTitleEdit();
    setState(() => _editingTitle = false);
  }

  @override
  Widget build(BuildContext context) {
    final d = widget.card;
    final trashed = d['trashedAt'] != null;
    final pinned = d['pinned'] == true;
    final archived = d['archived'] == true;
    final snapshot = d['snapshot'] as Map?;
    final enrichment = d['enrichment'] as Map?;
    final detailAssets = captureImageAssets(d['assets']);
    final snapshotCover = captureSnapshotCover(d);
    final imageTitle = '${d['displayTitle'] ?? '收集图片'}';
    final hasReadable = captureHasReadableSnapshot(d);
    final source = captureHttpUri(d['sourceUrl']);
    final isLink = d['kind'] == 'link';
    final showOriginal = (isLink || hasReadable) && !widget.linkReader;
    final isBookmark = isLink && !hasReadable;
    final titleSection = CaptureDetailTitleSection(
      card: d,
      trashed: trashed,
      busy: widget.busy,
      showTitleEditor: _showTitleEditor,
      titleController: widget.titleController,
      titleFocus: widget.titleFocus,
      titleProblem: widget.titleProblem,
      titleConflict: widget.titleConflict,
      titleSaved: widget.titleSaved,
      titleSaving: widget.titleSaving,
      onEnterTitleEdit: _enterTitleEdit,
      onTitleChanged: widget.onTitleChanged,
      onCommitTitle: widget.onCommitTitle,
      onCancelTitleEdit: _cancelTitleEdit,
      onSaveTitle: widget.onSaveTitle,
      onReadLatestTitle: widget.onReadLatestTitle,
    );
    final entries = (d['entries'] as List? ?? []).whereType<Map>().toList();

    return ensureKbShadTheme(
      context,
      child: Material(
        color: Colors.transparent,
        child: Column(
          children: [
            Expanded(
              child: ListView(
                key: ValueKey('capture-detail-scroll-${d['id']}'),
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
                children: [
                  if (!isBookmark || showOriginal) ...[
                    titleSection,
                    const SizedBox(height: 16),
                  ],
                  if (isLink || hasReadable) ...[
                    Align(
                      alignment: Alignment.centerLeft,
                      child: KbSegmentedControl<bool>(
                        value: widget.linkReader,
                        semanticLabel: '阅读模式',
                        options: [
                          KbSegmentedOption(
                            value: true,
                            label: hasReadable ? '站内阅读' : '书签',
                            icon: hasReadable
                                ? LucideIcons.bookOpen
                                : LucideIcons.bookmark,
                          ),
                          const KbSegmentedOption(
                            value: false,
                            label: '原始输入 / 快照',
                            icon: LucideIcons.fileText,
                          ),
                        ],
                        onChanged: widget.onToggleLinkReader,
                      ),
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (isBookmark && !showOriginal) ...[
                    CaptureDetailBookmark(
                      title: titleSection,
                      card: d,
                      source: source,
                      cover: snapshotCover,
                      loadAsset: widget.loadAsset,
                      peekAsset: widget.peekAsset,
                      onRetryAsset: widget.onRetryAsset,
                      onOpenLink: widget.onOpenLink,
                    ),
                    const SizedBox(height: 16),
                  ] else if (hasReadable &&
                      !showOriginal &&
                      snapshot != null) ...[
                    CaptureDetailMarkdownReader(
                      markdown: snapshot['readableMarkdown'] as String,
                      onOpenLink: widget.onOpenLink,
                      onCopyCodeBlock: widget.onCopyCodeBlock,
                    ),
                    const SizedBox(height: 16),
                  ] else if ('${d['rawText'] ?? ''}'.trim().isNotEmpty) ...[
                    CaptureDetailRawBody(card: d),
                    const SizedBox(height: 14),
                  ],
                  if (snapshot?['readableMarkdown'] case final String markdown
                      when showOriginal &&
                          !hasReadable &&
                          markdown.trim().isNotEmpty) ...[
                    const CaptureDetailSectionHeader(
                      title: '抓取文本',
                      icon: LucideIcons.fileText,
                    ),
                    const SizedBox(height: 8),
                    CaptureDetailMarkdownReader(
                      markdown: markdown,
                      onOpenLink: widget.onOpenLink,
                      onCopyCodeBlock: widget.onCopyCodeBlock,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if ((!isBookmark || showOriginal) &&
                      (source != null || d['sourceUrl'] != null)) ...[
                    CaptureDetailSourceBar(
                      source: source,
                      rawSourceUrl: d['sourceUrl'] as String?,
                      showUrl:
                          showOriginal &&
                          (source == null ||
                              captureHttpUri(d['rawText']) != source),
                      onOpenLink: widget.onOpenLink,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (d['kind'] == 'image' && detailAssets.isNotEmpty) ...[
                    CaptureImageGallery(
                      images: detailAssets,
                      title: imageTitle,
                      activeImageId: widget.activeImageId,
                      loadAsset: widget.loadAsset,
                      peekAsset: widget.peekAsset,
                      onRetryAsset: widget.onRetryAsset,
                      onSelectImage: widget.onSelectImage,
                    ),
                    const SizedBox(height: 18),
                  ] else if (detailAssets.isNotEmpty) ...[
                    for (final (index, asset) in detailAssets.indexed) ...[
                      CaptureAttachmentView(
                        asset: asset,
                        label: '$imageTitle · 附件 ${index + 1}',
                        loadAsset: widget.loadAsset,
                        peekAsset: widget.peekAsset,
                        onRetryAsset: widget.onRetryAsset,
                      ),
                      const SizedBox(height: 12),
                    ],
                  ],
                  if (snapshot != null ||
                      enrichment != null ||
                      !trashed ||
                      d['sourceUrl'] != null) ...[
                    CaptureDetailMetadataCard(
                      card: d,
                      trashed: trashed,
                      busy: widget.busy,
                      linkReader: widget.linkReader,
                      snapshot: snapshot,
                      snapshotCover: snapshotCover,
                      imageTitle: imageTitle,
                      enrichment: enrichment,
                      loadAsset: widget.loadAsset,
                      peekAsset: widget.peekAsset,
                      onRetryAsset: widget.onRetryAsset,
                      onRefreshSnapshot: widget.onRefreshSnapshot,
                      onReEnrich: widget.onReEnrich,
                    ),
                    const SizedBox(height: 20),
                  ],
                  CaptureDetailTagsSection(
                    card: d,
                    trashed: trashed,
                    busy: widget.busy,
                    tagController: widget.tagController,
                    tagFocus: widget.tagFocus,
                    tagSuggestions: widget.tagSuggestions,
                    onAddTag: widget.onAddTag,
                    onRemoveTag: widget.onRemoveTag,
                  ),
                  const SizedBox(height: 20),
                  CaptureDetailEntriesSection(
                    entries: entries,
                    trashed: trashed,
                    busy: widget.busy,
                    entrySaving: widget.entrySaving,
                    entryController: widget.entryController,
                    onAddEntry: widget.onAddEntry,
                    onEditEntry: widget.onEditEntry,
                    onDeleteEntry: widget.onDeleteEntry,
                  ),
                ],
              ),
            ),
            CaptureDetailBottomBar(
              trashed: trashed,
              pinned: pinned,
              archived: archived,
              busy: widget.busy,
              onOpenAgent: widget.onOpenAgent,
              promoting: widget.promoting,
              onPromote: widget.onPromote,
              onCardAction: widget.onCardAction,
            ),
          ],
        ),
      ),
    );
  }
}
