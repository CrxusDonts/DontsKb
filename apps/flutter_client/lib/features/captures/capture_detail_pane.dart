import 'dart:async';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_repository.dart';
import 'capture_widgets.dart';

/// Reading-first Warm Editorial detail pane for a single capture card.
///
/// Features a fixed 46px header, calm reading view by default with a smooth
/// 180ms edit toggle for the title, `GptMarkdown` web reader inside
/// `SelectionArea`, structured snapshot & AI enrichment card, timeline-style
/// follow-up entries, and a fixed bottom action bar highlighting「用 Agent 整理」.
class CaptureDetailPane extends StatefulWidget {
  const CaptureDetailPane({
    super.key,
    required this.card,
    required this.busy,
    required this.entrySaving,
    required this.linkReader,
    required this.showBackButton,
    required this.hasPrevious,
    required this.hasNext,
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
    required this.onRetryAsset,
    required this.onSelectImage,
    required this.onClose,
    required this.onPrevious,
    required this.onNext,
    required this.onCopyMarkdown,
    required this.onToggleLinkReader,
    required this.onTitleChanged,
    required this.onCommitTitle,
    required this.onCancelTitleEdit,
    required this.onSaveTitle,
    required this.onReadLatestTitle,
    required this.onOpenLink,
    required this.onOpenDocument,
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
  final bool linkReader;
  final bool showBackButton;
  final bool hasPrevious;
  final bool hasNext;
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
  final ValueChanged<String> onRetryAsset;
  final ValueChanged<String> onSelectImage;
  final VoidCallback onClose;
  final VoidCallback? onPrevious;
  final VoidCallback? onNext;
  final VoidCallback onCopyMarkdown;
  final ValueChanged<bool> onToggleLinkReader;
  final VoidCallback onTitleChanged;
  final VoidCallback onCommitTitle;
  final VoidCallback onCancelTitleEdit;
  final VoidCallback onSaveTitle;
  final VoidCallback onReadLatestTitle;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onOpenDocument;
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

  static bool _isComposing(TextEditingController controller) {
    final range = controller.value.composing;
    return range.isValid && !range.isCollapsed;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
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
    final linkedDocs = captureLinkedDocuments(d);
    final entries = (d['entries'] as List? ?? []).whereType<Map>().toList();

    return ensureKbShadTheme(
      context,
      child: ColoredBox(
        color: kb.paper,
        child: Column(
          children: [
            _header(context, d, trashed: trashed, pinned: pinned),
            Expanded(
              child: ListView(
                key: ValueKey('capture-detail-scroll-${d['id']}'),
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
                children: [
                  _titleSection(context, d, trashed: trashed),
                  const SizedBox(height: 16),
                  if (hasReadable) ...[
                    Align(
                      alignment: Alignment.centerLeft,
                      child: CaptureSegmentedControl<bool>(
                        value: widget.linkReader,
                        semanticLabel: '阅读模式',
                        options: const [
                          (
                            value: true,
                            label: '站内阅读',
                            icon: LucideIcons.bookOpen,
                          ),
                          (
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
                  if (hasReadable && widget.linkReader && snapshot != null) ...[
                    _markdownReader(
                      context,
                      snapshot['readableMarkdown'] as String,
                    ),
                    const SizedBox(height: 16),
                  ] else if ('${d['rawText'] ?? ''}'.trim().isNotEmpty) ...[
                    _rawBody(context, d),
                    const SizedBox(height: 14),
                  ],
                  if (source != null || d['sourceUrl'] != null) ...[
                    _sourceBar(context, source, d['sourceUrl'] as String?),
                    const SizedBox(height: 16),
                  ],
                  if (d['kind'] == 'image' && detailAssets.isNotEmpty) ...[
                    _imageGallery(context, detailAssets, imageTitle),
                    const SizedBox(height: 18),
                  ] else if (detailAssets.isNotEmpty) ...[
                    for (final (index, asset) in detailAssets.indexed) ...[
                      _assetView(
                        context,
                        asset,
                        '$imageTitle · 附件 ${index + 1}',
                      ),
                      const SizedBox(height: 12),
                    ],
                  ],
                  if (snapshot != null ||
                      enrichment != null ||
                      !trashed ||
                      d['sourceUrl'] != null) ...[
                    _metadataCard(
                      context,
                      d,
                      trashed: trashed,
                      snapshot: snapshot,
                      snapshotCover: snapshotCover,
                      imageTitle: imageTitle,
                      enrichment: enrichment,
                    ),
                    const SizedBox(height: 20),
                  ],
                  if (linkedDocs.isNotEmpty) ...[
                    _linkedDocsSection(context, linkedDocs),
                    const SizedBox(height: 20),
                  ],
                  _tagsSection(context, d, trashed: trashed),
                  const SizedBox(height: 20),
                  _entriesSection(context, entries, trashed: trashed),
                ],
              ),
            ),
            _bottomBar(
              context,
              trashed: trashed,
              pinned: pinned,
              archived: archived,
            ),
          ],
        ),
      ),
    );
  }

  Widget _header(
    BuildContext context,
    Map<String, dynamic> card, {
    required bool trashed,
    required bool pinned,
  }) {
    final kb = context.kb;
    final status = captureCardStateBadge(card);
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    return WindowDragArea(
      child: Container(
        height: kMacTitlebarHeight,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          color: kb.paper,
          border: Border(
            bottom: BorderSide(color: kb.line.withValues(alpha: 0.7)),
          ),
        ),
        child: Row(
          children: [
            if (widget.showBackButton && sidebarCollapsed) ...[
              const MacTrafficLightSpacer(),
              const SizedBox(width: 36),
            ],
            if (widget.showBackButton) ...[
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                onPressed: widget.onClose,
                leading: Icon(
                  LucideIcons.arrowLeft,
                  size: 14,
                  color: kb.fgMuted,
                ),
                child: const Text('返回收集箱'),
              ),
              const SizedBox(width: 6),
            ],
            Icon(captureKindIcon(card['kind']), size: 14, color: kb.fgMuted),
            const SizedBox(width: 6),
            KbStatusPill(label: status.label, tone: status.tone),
            if (pinned && !trashed) ...[
              const SizedBox(width: 6),
              Icon(LucideIcons.pin, size: 13, color: kb.primary),
            ],
            const Spacer(),
            IconButton(
              onPressed: widget.hasPrevious && !widget.busy
                  ? widget.onPrevious
                  : null,
              icon: const Icon(LucideIcons.chevronLeft, size: 16),
              tooltip: '上一张卡片 (K)',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
            IconButton(
              onPressed: widget.hasNext && !widget.busy ? widget.onNext : null,
              icon: const Icon(LucideIcons.chevronRight, size: 16),
              tooltip: '下一张卡片 (J)',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
            IconButton(
              onPressed: widget.onCopyMarkdown,
              icon: const Icon(LucideIcons.copy, size: 15),
              tooltip: '复制 Markdown',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
            IconButton(
              onPressed: widget.onClose,
              icon: const Icon(LucideIcons.x, size: 16),
              tooltip: '关闭详情',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
          ],
        ),
      ),
    );
  }

  Widget _titleSection(
    BuildContext context,
    Map<String, dynamic> card, {
    required bool trashed,
  }) {
    final kb = context.kb;
    final display = captureDisplayTitle(card);
    final created = captureFormatTimestamp(card['createdAt']);
    final host = captureSourceHost(card);
    final metaParts = [captureKindLabel(card['kind']), ?created, ?host];

    return Column(
      key: ValueKey('capture-detail-${card['id']}'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        AnimatedSize(
          duration: KbMotion.expandOf(context),
          curve: KbMotion.curve,
          alignment: Alignment.topLeft,
          child: _showTitleEditor
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TextField(
                      controller: widget.titleController,
                      focusNode: widget.titleFocus,
                      style: kb.uiTextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                        height: 1.45,
                        color: kb.fg,
                      ),
                      readOnly: widget.busy,
                      maxLength: 300,
                      maxLengthEnforcement:
                          MaxLengthEnforcement.truncateAfterCompositionEnds,
                      decoration: InputDecoration(
                        isDense: true,
                        labelText: '卡片标题',
                        hintText: display,
                        counterText: '',
                        filled: true,
                        fillColor: kb.surface,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 9,
                        ),
                      ),
                      onChanged: (_) => widget.onTitleChanged(),
                      onEditingComplete: widget.onCommitTitle,
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        CaptureEditorialButton(
                          label: '取消',
                          compact: true,
                          onPressed: widget.busy ? null : _cancelTitleEdit,
                        ),
                        const SizedBox(width: 6),
                        CaptureEditorialButton(
                          label: widget.titleSaving ? '正在保存标题…' : '保存标题',
                          primary: true,
                          compact: true,
                          busy: widget.titleSaving,
                          onPressed: widget.busy ? null : widget.onCommitTitle,
                        ),
                      ],
                    ),
                  ],
                )
              : Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: SelectableText(
                        display,
                        style: kb.serifTextStyle(
                          fontSize: 19,
                          fontWeight: FontWeight.w600,
                          height: 1.4,
                          letterSpacing: -0.15,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    if (!trashed)
                      IconButton(
                        onPressed: widget.busy ? null : _enterTitleEdit,
                        icon: Icon(
                          LucideIcons.pencil,
                          size: 14,
                          color: kb.fgMuted,
                        ),
                        tooltip: '编辑标题',
                        visualDensity: VisualDensity.compact,
                        constraints: const BoxConstraints(
                          minWidth: 28,
                          minHeight: 28,
                        ),
                        padding: EdgeInsets.zero,
                      ),
                  ],
                ),
        ),
        const SizedBox(height: 6),
        Text(
          metaParts.join(' · '),
          style: kb.uiTextStyle(fontSize: 12, height: 1.4, color: kb.fgFaint),
        ),
        if (widget.titleProblem case final problem?) ...[
          const SizedBox(height: 8),
          CaptureInlineAlert(
            message: problem,
            tone: widget.titleConflict
                ? KbStatusTone.warning
                : KbStatusTone.danger,
            action: !trashed
                ? CaptureEditorialButton(
                    label: widget.titleConflict ? '读取最新版本' : '重试保存标题',
                    compact: true,
                    onPressed: widget.busy
                        ? null
                        : widget.titleConflict
                        ? widget.onReadLatestTitle
                        : widget.onSaveTitle,
                  )
                : null,
          ),
        ] else if (widget.titleSaved || widget.titleSaving) ...[
          const SizedBox(height: 4),
          Semantics(
            liveRegion: true,
            label: widget.titleSaved ? '标题已保存' : '正在保存标题',
            child: Tooltip(
              message: widget.titleSaved ? '标题已保存' : '正在保存标题…',
              child: widget.titleSaved
                  ? Icon(LucideIcons.check, size: 13, color: kb.success)
                  : SizedBox(
                      width: 12,
                      height: 12,
                      child: KbMotion.shouldAnimateAmbient(context)
                          ? CircularProgressIndicator(
                              strokeWidth: 1.6,
                              color: kb.fgFaint,
                            )
                          : Icon(
                              LucideIcons.clock,
                              size: 12,
                              color: kb.fgFaint,
                            ),
                    ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _rawBody(BuildContext context, Map<String, dynamic> card) {
    final kb = context.kb;
    final raw = '${card['rawText']}';
    final isQuote = card['kind'] == 'quote';
    final content = SelectableText(
      raw,
      style: isQuote
          ? kb.serifTextStyle(fontSize: 14.5, height: 1.85, color: kb.fg)
          : kb.uiTextStyle(fontSize: 14, height: 1.8, color: kb.fg),
    );
    if (!isQuote) return content;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: BoxDecoration(
        color: kb.subtle.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusCard,
        border: Border(left: BorderSide(color: kb.accent, width: 2.5)),
      ),
      child: content,
    );
  }

  Widget _markdownReader(BuildContext context, String markdown) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
      ),
      child: SelectionArea(
        child: GptMarkdownTheme(
          gptThemeData: kbGptMarkdownTheme(kb),
          child: GptMarkdown(
            markdown,
            isStreaming: false,
            style: kb.uiTextStyle(fontSize: 14, height: 1.8, color: kb.fg),
            onLinkTap: (url, _) {
              if (captureHttpUri(url) case final uri?) {
                widget.onOpenLink(uri);
              }
            },
            imageBuilder: (context, imageUrl, width, height) => Container(
              margin: const EdgeInsets.symmetric(vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: kb.subtle,
                borderRadius: kb.borderRadiusMenuItem,
                border: Border.all(color: kb.line),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.image, size: 13, color: kb.fgMuted),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      imageUrl.isEmpty ? '图片' : imageUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  ),
                ],
              ),
            ),
            codeBuilder: (context, name, code, closed) => Container(
              margin: const EdgeInsets.symmetric(vertical: 8),
              decoration: BoxDecoration(
                color: kb.codeBg,
                borderRadius: kb.borderRadiusSurface,
                border: Border.all(color: kb.codeHead),
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    color: kb.codeHead,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 6,
                    ),
                    child: Row(
                      children: [
                        Text(
                          name.isEmpty ? 'text' : name,
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            color: kb.codeMuted,
                          ),
                        ),
                        const Spacer(),
                        MouseRegion(
                          cursor: SystemMouseCursors.click,
                          child: GestureDetector(
                            onTap: () => widget.onCopyCodeBlock(code),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  LucideIcons.copy,
                                  size: 12,
                                  color: kb.codeMuted,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  '复制',
                                  style: kb.uiTextStyle(
                                    fontSize: 11.5,
                                    color: kb.codeMuted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      code,
                      style: kb.monoTextStyle(
                        fontSize: 12.5,
                        height: 1.55,
                        color: kb.codeFg,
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

  Widget _sourceBar(BuildContext context, Uri? source, String? rawSourceUrl) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
      ),
      child: Row(
        children: [
          Icon(LucideIcons.link2, size: 14, color: kb.fgFaint),
          const SizedBox(width: 8),
          Expanded(
            child: SelectableText(
              rawSourceUrl ?? source.toString(),
              style: kb.uiTextStyle(
                fontSize: 12,
                height: 1.4,
                color: kb.fgMuted,
              ),
            ),
          ),
          if (source != null) ...[
            const SizedBox(width: 8),
            CaptureEditorialButton(
              label: '打开原链接',
              icon: LucideIcons.externalLink,
              compact: true,
              onPressed: () => widget.onOpenLink(source),
            ),
          ],
        ],
      ),
    );
  }

  Widget _metadataCard(
    BuildContext context,
    Map<String, dynamic> card, {
    required bool trashed,
    required Map? snapshot,
    required CaptureImageAsset? snapshotCover,
    required String imageTitle,
    required Map? enrichment,
  }) {
    final kb = context.kb;
    final showSnapshot =
        snapshot != null || (!trashed && card['sourceUrl'] != null);
    final showEnrichment = enrichment != null || !trashed;
    final snapTitle = snapshot?['title'] as String?;
    final snapDesc = snapshot?['description'] as String?;

    return Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: kb.shadowCard,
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
                              ? '网页快照：${_captureBackendStatusLabel(snapshot['status'])}'
                              : '网页快照',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      if (!trashed && card['sourceUrl'] != null)
                        CaptureEditorialButton(
                          label: '重新抓取',
                          icon: LucideIcons.refreshCw,
                          compact: true,
                          onPressed: widget.busy
                              ? null
                              : widget.onRefreshSnapshot,
                        ),
                    ],
                  ),
                  if (!widget.linkReader && snapshotCover != null) ...[
                    const SizedBox(height: 10),
                    _assetView(context, snapshotCover, '$imageTitle · 网页封面'),
                  ],
                  if (!widget.linkReader &&
                      snapTitle != null &&
                      snapTitle.trim().isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Text(
                      '网页标题',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                    ),
                    const SizedBox(height: 3),
                    SelectableText(
                      snapTitle,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                        height: 1.5,
                        color: kb.fg,
                      ),
                    ),
                  ],
                  if (!widget.linkReader &&
                      snapDesc != null &&
                      snapDesc.trim().isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Text(
                      '网页描述',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                    ),
                    const SizedBox(height: 3),
                    SelectableText(
                      snapDesc,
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
            Divider(
              height: 1,
              thickness: 1,
              color: kb.line.withValues(alpha: 0.7),
            ),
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
                            ? kb.accent
                            : kb.primary,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          enrichment == null
                              ? '暂无 AI 摘要'
                              : 'AI 理解：${_captureBackendStatusLabel(enrichment['status'])}',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      if (!trashed)
                        CaptureEditorialButton(
                          label: '重新理解',
                          icon: LucideIcons.sparkles,
                          compact: true,
                          onPressed: widget.busy ? null : widget.onReEnrich,
                        ),
                    ],
                  ),
                  if (enrichment?['summary'] != null) ...[
                    const SizedBox(height: 8),
                    SelectableText(
                      '${enrichment!['summary']}',
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        height: 1.65,
                        color: kb.fg,
                      ),
                    ),
                  ],
                  if (enrichment?['imageCaption'] != null) ...[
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

  Widget _linkedDocsSection(
    BuildContext context,
    List<({String id, String title})> docs,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionHeader(context, '关联页面', LucideIcons.fileText),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final doc in docs)
              CaptureTagChip(
                label: doc.title,
                prefix: '',
                active: true,
                onTap: () => widget.onOpenDocument(doc.id),
              ),
          ],
        ),
      ],
    );
  }

  Widget _tagsSection(
    BuildContext context,
    Map<String, dynamic> card, {
    required bool trashed,
  }) {
    final kb = context.kb;
    final tags = (card['tags'] as List? ?? []).whereType<Map>().toList();
    final assignedLower = {
      for (final item in tags) (item['name'] as String).toLowerCase(),
    };

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionHeader(context, '标签', LucideIcons.hash),
        const SizedBox(height: 8),
        if (tags.isNotEmpty) ...[
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final t in tags)
                CaptureTagChip(
                  label: '${t['name']}',
                  prefix: '',
                  active: true,
                  suggested: t['origin'] == 'ai',
                  deleteTooltip: '移除标签 ${t['name']}',
                  onDelete: trashed || widget.busy
                      ? null
                      : () => widget.onRemoveTag(t['name'] as String),
                ),
            ],
          ),
          const SizedBox(height: 10),
        ],
        if (!trashed) ...[
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: widget.tagController,
                  focusNode: widget.tagFocus,
                  readOnly: widget.busy,
                  style: kb.uiTextStyle(fontSize: 13),
                  decoration: InputDecoration(
                    labelText: '添加标签',
                    isDense: true,
                    filled: true,
                    fillColor: kb.surface,
                  ),
                  onEditingComplete: () =>
                      widget.onAddTag(widget.tagController.text),
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                onPressed: widget.busy
                    ? null
                    : () => widget.onAddTag(widget.tagController.text),
                icon: Icon(LucideIcons.plus, size: 16, color: kb.fgMuted),
                tooltip: '添加标签',
                visualDensity: VisualDensity.compact,
              ),
            ],
          ),
          ListenableBuilder(
            listenable: Listenable.merge([
              widget.tagFocus,
              widget.tagController,
            ]),
            builder: (context, _) {
              if (!widget.tagFocus.hasFocus ||
                  widget.busy ||
                  _isComposing(widget.tagController)) {
                return const SizedBox.shrink();
              }
              final query = widget.tagController.text
                  .trim()
                  .replaceFirst(RegExp(r'^#+'), '')
                  .toLowerCase();
              final matches = widget.tagSuggestions
                  .map((item) => item.name)
                  .where((name) {
                    final key = name.toLowerCase();
                    return !assignedLower.contains(key) && key.contains(query);
                  })
                  .take(8)
                  .toList();
              if (matches.isEmpty) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.only(top: 14),
                child: TextFieldTapRegion(
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final name in matches)
                        CaptureTagChip(
                          key: ValueKey('capture-tag-suggestion-$name'),
                          label: name,
                          onTap: () => widget.onAddTag(name),
                        ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ],
    );
  }

  Widget _entriesSection(
    BuildContext context,
    List<Map> entries, {
    required bool trashed,
  }) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sectionHeader(
          context,
          '追记',
          LucideIcons.messageSquareText,
          trailing: entries.isNotEmpty ? '${entries.length}' : null,
        ),
        const SizedBox(height: 10),
        if (entries.isNotEmpty) ...[
          for (final (index, entry) in entries.indexed)
            _timelineEntry(
              context,
              entry,
              isLast: index == entries.length - 1,
              trashed: trashed,
            ),
          const SizedBox(height: 10),
        ],
        if (!trashed)
          Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              boxShadow: kb.shadowCard,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Focus(
                    onKeyEvent: (_, event) {
                      if (event is! KeyDownEvent ||
                          event.logicalKey != LogicalKeyboardKey.enter ||
                          HardwareKeyboard.instance.isShiftPressed) {
                        return KeyEventResult.ignored;
                      }
                      if (_isComposing(widget.entryController)) {
                        return KeyEventResult.ignored;
                      }
                      widget.onAddEntry();
                      return KeyEventResult.handled;
                    },
                    child: TextField(
                      controller: widget.entryController,
                      maxLines: null,
                      readOnly: widget.entrySaving,
                      style: kb.uiTextStyle(fontSize: 13, height: 1.55),
                      decoration: InputDecoration(
                        labelText: '添加追记',
                        floatingLabelBehavior: FloatingLabelBehavior.never,
                        isDense: true,
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: const EdgeInsets.symmetric(vertical: 4),
                      ),
                    ),
                  ),
                ),
                IconButton(
                  onPressed: widget.busy ? null : widget.onAddEntry,
                  icon: Icon(LucideIcons.send, size: 15, color: kb.primary),
                  tooltip: '保存追记',
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 30,
                    minHeight: 30,
                  ),
                  padding: EdgeInsets.zero,
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _timelineEntry(
    BuildContext context,
    Map entry, {
    required bool isLast,
    required bool trashed,
  }) {
    final kb = context.kb;
    final timestamp = captureFormatTimestamp(entry['createdAt']);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 18,
            child: Column(
              children: [
                const SizedBox(height: 6),
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: kb.accent,
                    shape: BoxShape.circle,
                  ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 1,
                      margin: const EdgeInsets.symmetric(vertical: 4),
                      color: kb.line,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: isLast ? 0 : 12),
              child: Container(
                padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
                decoration: BoxDecoration(
                  color: kb.surface,
                  borderRadius: kb.borderRadiusCard,
                  boxShadow: kb.shadowCard,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: SelectableText(
                            '${entry['body'] ?? ''}',
                            style: kb.uiTextStyle(
                              fontSize: 13.5,
                              height: 1.6,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        if (!trashed) ...[
                          IconButton(
                            icon: Icon(
                              LucideIcons.pencil,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            tooltip: '编辑追记',
                            onPressed: widget.busy
                                ? null
                                : () => widget.onEditEntry(entry),
                            visualDensity: VisualDensity.compact,
                            constraints: const BoxConstraints(
                              minWidth: 26,
                              minHeight: 26,
                            ),
                            padding: EdgeInsets.zero,
                          ),
                          IconButton(
                            icon: Icon(
                              LucideIcons.trash2,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            tooltip: '删除追记',
                            onPressed: widget.busy
                                ? null
                                : () => widget.onDeleteEntry('${entry['id']}'),
                            visualDensity: VisualDensity.compact,
                            constraints: const BoxConstraints(
                              minWidth: 26,
                              minHeight: 26,
                            ),
                            padding: EdgeInsets.zero,
                          ),
                        ],
                      ],
                    ),
                    if (timestamp != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        timestamp,
                        style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _bottomBar(
    BuildContext context, {
    required bool trashed,
    required bool pinned,
    required bool archived,
  }) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: kb.paper,
        border: Border(top: BorderSide(color: kb.line.withValues(alpha: 0.7))),
      ),
      child: trashed
          ? Row(
              children: [
                CaptureEditorialButton(
                  label: '恢复',
                  icon: LucideIcons.rotateCcw,
                  onPressed: widget.busy
                      ? null
                      : () => widget.onCardAction(CaptureCardAction.restore),
                ),
                const Spacer(),
                CaptureEditorialButton(
                  label: '永久删除',
                  icon: LucideIcons.trash2,
                  danger: true,
                  onPressed: widget.busy
                      ? null
                      : () => widget.onCardAction(CaptureCardAction.delete),
                ),
              ],
            )
          : Row(
              children: [
                CaptureEditorialButton(
                  label: '用 Agent 整理',
                  icon: LucideIcons.sparkles,
                  primary: true,
                  compact: true,
                  onPressed: widget.busy ? null : widget.onOpenAgent,
                ),
                const Spacer(),
                CaptureEditorialButton(
                  label: '转为文章',
                  icon: LucideIcons.fileOutput,
                  compact: true,
                  onPressed: widget.busy ? null : widget.onPromote,
                ),
                const SizedBox(width: 4),
                IconButton(
                  onPressed: widget.busy
                      ? null
                      : () => widget.onCardAction(CaptureCardAction.archive),
                  style: IconButton.styleFrom(
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    minimumSize: const Size(30, 30),
                    padding: EdgeInsets.zero,
                  ),
                  icon: Icon(
                    archived ? LucideIcons.archiveRestore : LucideIcons.archive,
                    size: 16,
                    color: kb.fgMuted,
                  ),
                  tooltip: archived ? '取消归档' : '归档',
                  visualDensity: VisualDensity.compact,
                ),
                PopupMenuButton<CaptureCardAction>(
                  key: const ValueKey('capture-detail-more-actions'),
                  tooltip: '更多操作',
                  enabled: !widget.busy,
                  padding: EdgeInsets.zero,
                  style: IconButton.styleFrom(
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    minimumSize: const Size(30, 30),
                    padding: EdgeInsets.zero,
                  ),
                  color: kb.surface,
                  surfaceTintColor: Colors.transparent,
                  shape: RoundedRectangleBorder(
                    borderRadius: kb.borderRadiusCard,
                    side: BorderSide(color: kb.lineStrong),
                  ),
                  icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
                  onSelected: widget.onCardAction,
                  itemBuilder: (_) => [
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
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              color: kb.danger,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            ),
    );
  }

  Widget _sectionHeader(
    BuildContext context,
    String title,
    IconData icon, {
    String? trailing,
  }) {
    final kb = context.kb;
    return Row(
      children: [
        Icon(icon, size: 13.5, color: kb.fgFaint),
        const SizedBox(width: 6),
        Text(
          title,
          style: kb.uiTextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: kb.fgMuted,
          ),
        ),
        if (trailing != null) ...[
          const SizedBox(width: 6),
          Text(
            trailing,
            style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
          ),
        ],
      ],
    );
  }

  Widget _imageGallery(
    BuildContext context,
    List<CaptureImageAsset> images,
    String title,
  ) {
    final kb = context.kb;
    final selected = images.indexWhere(
      (asset) => asset.id == widget.activeImageId,
    );
    final index = selected < 0 ? 0 : selected;
    final image = images[index];
    final width = image.width ?? 0, height = image.height ?? 0;
    final size = width > 0 && height > 0 ? '$width×$height' : '';
    final counter = '${index + 1} / ${images.length}';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          decoration: BoxDecoration(
            color: kb.surface,
            borderRadius: kb.borderRadiusSurface,
            boxShadow: kb.shadowCard,
          ),
          padding: const EdgeInsets.all(10),
          child: Column(
            children: [
              _assetView(context, image, '$title · 第 ${index + 1} 张图片'),
              if (images.length > 1)
                Row(
                  children: [
                    IconButton(
                      tooltip: '上一张图片',
                      onPressed: index > 0
                          ? () => widget.onSelectImage(images[index - 1].id)
                          : null,
                      icon: const Icon(LucideIcons.chevronLeft, size: 16),
                    ),
                    Expanded(
                      child: Text(
                        size.isEmpty ? counter : '$counter · $size',
                        textAlign: TextAlign.center,
                        style: kb.monoTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: '下一张图片',
                      onPressed: index + 1 < images.length
                          ? () => widget.onSelectImage(images[index + 1].id)
                          : null,
                      icon: const Icon(LucideIcons.chevronRight, size: 16),
                    ),
                  ],
                )
              else if (size.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    size,
                    style: kb.monoTextStyle(fontSize: 11.5, color: kb.fgFaint),
                  ),
                ),
            ],
          ),
        ),
        if (images.length > 1) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final (i, asset) in images.indexed)
                Semantics(
                  selected: i == index,
                  child: Tooltip(
                    message: '查看第 ${i + 1} 张图片',
                    child: MouseRegion(
                      cursor: SystemMouseCursors.click,
                      child: GestureDetector(
                        onTap: () => widget.onSelectImage(asset.id),
                        child: Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            borderRadius: kb.borderRadiusMenuItem,
                            border: Border.all(
                              color: i == index ? kb.primary : kb.line,
                              width: i == index ? 2 : 1,
                            ),
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(4),
                            child: SizedBox.square(
                              dimension: 52,
                              child: CaptureImageThumbnail(
                                bytes: widget.loadAsset(asset.id),
                                label: '缩略图 ${i + 1}',
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _assetView(
    BuildContext context,
    CaptureImageAsset asset,
    String label,
  ) {
    final kb = context.kb;
    final id = asset.id;
    return FutureBuilder<Uint8List>(
      key: ValueKey('capture-asset-$id'),
      future: widget.loadAsset(id),
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return Semantics(
            label: '正在加载附件',
            child: ExcludeSemantics(
              child: KbSkeleton(
                enabled: true,
                child: Container(
                  height: 160,
                  decoration: BoxDecoration(
                    color: kb.line,
                    borderRadius: kb.borderRadiusCard,
                  ),
                ),
              ),
            ),
          );
        }
        if (snapshot.hasError) {
          return CaptureInlineAlert(
            message: '附件加载失败',
            action: CaptureEditorialButton(
              label: '点击重试',
              compact: true,
              onPressed: () => widget.onRetryAsset(id),
            ),
          );
        }
        final bytes = snapshot.data;
        if (bytes == null) return const SizedBox.shrink();
        return Image.memory(
          bytes,
          width: double.infinity,
          height: 240,
          fit: BoxFit.contain,
          semanticLabel: label,
          frameBuilder: (context, image, frame, sync) {
            if (frame == null && !sync) return image;
            return Tooltip(
              message: '放大查看图片',
              child: MouseRegion(
                cursor: SystemMouseCursors.zoomIn,
                child: GestureDetector(
                  onTap: () => unawaited(
                    showDialog<void>(
                      context: context,
                      builder: (_) => CaptureImageViewer(
                        bytes: bytes,
                        label: label,
                        asset: asset,
                      ),
                    ),
                  ),
                  child: ClipRRect(
                    borderRadius: kb.borderRadiusCard,
                    child: image,
                  ),
                ),
              ),
            );
          },
          errorBuilder: (_, _, _) => Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              border: Border.all(color: kb.line),
            ),
            child: Row(
              children: [
                Icon(LucideIcons.paperclip, size: 16, color: kb.fgMuted),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '文件附件',
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: kb.fg,
                    ),
                  ),
                ),
                IconButton(
                  icon: Icon(LucideIcons.download, size: 16, color: kb.fgMuted),
                  tooltip: '保存附件',
                  onPressed: () async {
                    final location = await getSaveLocation(
                      suggestedName: 'attachment',
                    );
                    if (location != null) {
                      await XFile.fromData(bytes).saveTo(location.path);
                    }
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

String _captureBackendStatusLabel(Object? raw) => switch (raw) {
  'ready' => '已就绪',
  'pending' => '处理中',
  'queued' => '排队中',
  'processing' || 'running' => '处理中',
  'succeeded' || 'completed' => '已完成',
  'failed' || 'error' => '失败',
  'skipped' => '已跳过',
  'unavailable' => '不可用',
  _ => '未知',
};
