import 'dart:async';
import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'capture_images.dart';
import 'capture_widgets.dart';

class CaptureImageGallery extends StatelessWidget {
  const CaptureImageGallery({
    super.key,
    required this.images,
    required this.title,
    required this.activeImageId,
    required this.loadAsset,
    this.peekAsset,
    required this.onRetryAsset,
    required this.onSelectImage,
  });

  final List<CaptureImageAsset> images;
  final String title;
  final String? activeImageId;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<String> onRetryAsset;
  final ValueChanged<String> onSelectImage;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selected = images.indexWhere((asset) => asset.id == activeImageId);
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
            color: kb.well.withValues(alpha: 0.5),
            borderRadius: kb.borderRadiusTile,
            border: Border.all(color: kb.hairline, width: 0.5),
          ),
          padding: const EdgeInsets.all(12),
          child: Column(
            children: [
              CaptureAttachmentView(
                asset: image,
                label: '$title · 第 ${index + 1} 张图片',
                loadAsset: loadAsset,
                peekAsset: peekAsset,
                onRetryAsset: onRetryAsset,
              ),
              if (images.length > 1)
                Row(
                  children: [
                    IconButton(
                      tooltip: '上一张图片',
                      onPressed: index > 0
                          ? () => onSelectImage(images[index - 1].id)
                          : null,
                      icon: const Icon(LucideIcons.chevronLeft, size: 16),
                    ),
                    Expanded(
                      child: Text(
                        size.isEmpty ? counter : '$counter · $size',
                        textAlign: TextAlign.center,
                        style: kb.tabularTextStyle(
                          fontSize: 12,
                          color: kb.ink2,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: '下一张图片',
                      onPressed: index + 1 < images.length
                          ? () => onSelectImage(images[index + 1].id)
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
                    style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink3),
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
                        onTap: () => onSelectImage(asset.id),
                        child: Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            borderRadius: kb.borderRadiusRibbon,
                            border: Border.all(
                              color: i == index ? kb.amber : kb.hairline,
                              width: i == index ? 2 : 0.5,
                            ),
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(6),
                            child: SizedBox.square(
                              dimension: 52,
                              child: CaptureImageThumbnail(
                                bytes: loadAsset(asset.id),
                                initialBytes: peekAsset?.call(asset.id),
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
}

class CaptureAttachmentView extends StatelessWidget {
  const CaptureAttachmentView({
    super.key,
    required this.asset,
    required this.label,
    required this.loadAsset,
    this.peekAsset,
    required this.onRetryAsset,
  });

  final CaptureImageAsset asset;
  final String label;
  final CaptureImageLoader loadAsset;
  final CaptureImagePeek? peekAsset;
  final ValueChanged<String> onRetryAsset;

  Widget _buildResolved(BuildContext context, Uint8List bytes) {
    final kb = context.kb;
    return Image.memory(
      bytes,
      width: double.infinity,
      height: 240,
      fit: BoxFit.contain,
      gaplessPlayback: true,
      semanticLabel: label,
      frameBuilder: (context, image, frame, sync) {
        if (frame == null && !sync) return image;
        return Tooltip(
          message: '放大查看图片',
          child: MouseRegion(
            cursor: SystemMouseCursors.zoomIn,
            child: GestureDetector(
              onTap: () => unawaited(
                showKbDialog<void>(
                  context: context,
                  builder: (_) => CaptureImageViewer(
                    bytes: bytes,
                    label: label,
                    asset: asset,
                  ),
                ),
              ),
              child: ClipRRect(
                borderRadius: kb.borderRadiusRibbon,
                child: image,
              ),
            ),
          ),
        );
      },
      errorBuilder: (_, _, _) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: kb.well.withValues(alpha: 0.6),
          borderRadius: kb.borderRadiusTile,
          border: Border.all(color: kb.hairline, width: 0.5),
        ),
        child: Row(
          children: [
            Icon(LucideIcons.paperclip, size: 16, color: kb.ink2),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                '文件附件',
                style: kb.uiTextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w500,
                  color: kb.ink,
                ),
              ),
            ),
            IconButton(
              icon: Icon(LucideIcons.download, size: 16, color: kb.ink2),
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
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final id = asset.id;
    if (peekAsset?.call(id) case final cached?) {
      return KeyedSubtree(
        key: ValueKey('capture-asset-$id'),
        child: _buildResolved(context, cached),
      );
    }
    return FutureBuilder<Uint8List>(
      key: ValueKey('capture-asset-$id'),
      future: loadAsset(id),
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
                    color: kb.well,
                    borderRadius: kb.borderRadiusTile,
                  ),
                ),
              ),
            ),
          );
        }
        if (snapshot.hasError) {
          return KbBanner(
            message: '附件加载失败',
            trailing: CaptureActionButton(
              label: '点击重试',
              compact: true,
              onPressed: () => onRetryAsset(id),
            ),
            tone: KbStatusTone.danger,
            rounded: true,
            bordered: true,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          );
        }
        final bytes = snapshot.data;
        if (bytes == null) return const SizedBox.shrink();
        return _buildResolved(context, bytes);
      },
    );
  }
}
