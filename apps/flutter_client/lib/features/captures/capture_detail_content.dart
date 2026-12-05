// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_attachments.dart';
import 'capture_images.dart';
import 'capture_markdown.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Raw note or quote text block rendered in [CaptureDetailPane].
class CaptureDetailRawBody extends StatelessWidget {
  const CaptureDetailRawBody({super.key, required this.card});

  final Map<String, dynamic> card;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final raw = '${card['rawText']}';
    final isQuote = card['kind'] == 'quote';
    final content = SelectableText(
      raw,
      style: kb.uiTextStyle(
        fontSize: isQuote ? 14.5 : 14,
        height: isQuote ? 1.85 : 1.8,
        color: kb.ink,
      ),
    );
    if (!isQuote) return content;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusRibbon,
        border: Border(left: BorderSide(color: kb.amber, width: 2.5)),
      ),
      child: content,
    );
  }
}

/// Selectable `GptMarkdown` reader container for webpage snapshots.
class CaptureDetailMarkdownReader extends StatelessWidget {
  const CaptureDetailMarkdownReader({
    super.key,
    required this.markdown,
    required this.onOpenLink,
    required this.onCopyCodeBlock,
  });

  final String markdown;
  final ValueChanged<Uri> onOpenLink;
  final ValueChanged<String> onCopyCodeBlock;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: SelectionArea(
        child: GptMarkdownTheme(
          gptThemeData: kbGptMarkdownTheme(kb),
          child: GptMarkdown(
            markdown,
            isStreaming: false,
            style: kb.uiTextStyle(fontSize: 14, height: 1.8, color: kb.ink),
            onLinkTap: (url, _) {
              if (captureHttpUri(url) case final uri?) {
                onOpenLink(uri);
              }
            },
            imageBuilder: (context, imageUrl, width, height) => Container(
              margin: const EdgeInsets.symmetric(vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusRibbon,
                border: Border.all(color: kb.hairline, width: 0.5),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.image, size: 13, color: kb.ink2),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      imageUrl.isEmpty ? '图片' : imageUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
                    ),
                  ),
                ],
              ),
            ),
            codeBuilder: (context, name, code, closed) => Container(
              margin: const EdgeInsets.symmetric(vertical: 8),
              decoration: BoxDecoration(
                color: kb.codeBg,
                borderRadius: kb.borderRadiusRibbon,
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
                            onTap: () => onCopyCodeBlock(code),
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
}

/// Link bookmark summary card when no readable snapshot exists.
class CaptureDetailBookmark extends StatelessWidget {
  const CaptureDetailBookmark({
    super.key,
    required this.title,
    required this.card,
    required this.source,
    required this.cover,
    required this.loadAsset,
    this.peekAsset,
    required this.onRetryAsset,
    required this.onOpenLink,
  });

  final Widget title;
  final Map<String, dynamic> card;
  final Uri? source;
  final CaptureImageAsset? cover;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<String> onRetryAsset;
  final ValueChanged<Uri> onOpenLink;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final description = captureBookmarkDescription(card);
    return Container(
      key: const ValueKey('capture-bookmark'),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          title,
          if (description != null) ...[
            const SizedBox(height: 8),
            SelectableText(
              description,
              style: kb.uiTextStyle(
                fontSize: 14,
                height: 1.6,
                color: kb.fgMuted,
              ),
            ),
          ],
          if (cover != null) ...[
            const SizedBox(height: 10),
            CaptureAttachmentView(
              asset: cover!,
              label: '${captureDisplayTitle(card)} · 网页封面',
              loadAsset: loadAsset,
              peekAsset: peekAsset,
              onRetryAsset: onRetryAsset,
            ),
          ],
          if (source != null) ...[
            const SizedBox(height: 10),
            _openOriginalLinkButton(source!, onOpenLink),
          ],
        ],
      ),
    );
  }
}

/// Source URL bar / open original link action.
class CaptureDetailSourceBar extends StatelessWidget {
  const CaptureDetailSourceBar({
    super.key,
    required this.source,
    required this.rawSourceUrl,
    required this.showUrl,
    required this.onOpenLink,
  });

  final Uri? source;
  final String? rawSourceUrl;
  final bool showUrl;
  final ValueChanged<Uri> onOpenLink;

  @override
  Widget build(BuildContext context) {
    if (!showUrl && source != null) {
      return Align(
        alignment: Alignment.centerLeft,
        child: _openOriginalLinkButton(source!, onOpenLink),
      );
    }
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Row(
        children: [
          Icon(LucideIcons.link2, size: 14, color: kb.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: SelectableText(
              rawSourceUrl ?? source.toString(),
              style: kb.uiTextStyle(fontSize: 12, height: 1.4, color: kb.ink2),
            ),
          ),
          if (source != null) ...[
            const SizedBox(width: 8),
            _openOriginalLinkButton(source!, onOpenLink),
          ],
        ],
      ),
    );
  }
}

Widget _openOriginalLinkButton(Uri source, ValueChanged<Uri> onOpenLink) =>
    CaptureActionButton(
      label: '打开原链接',
      icon: LucideIcons.externalLink,
      compact: true,
      onPressed: () => onOpenLink(source),
    );
