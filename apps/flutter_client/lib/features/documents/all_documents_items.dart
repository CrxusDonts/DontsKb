// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

class AllDocumentsSkeletonList extends StatelessWidget {
  const AllDocumentsSkeletonList({super.key});

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: KbGlassPanel(
        radius: kb.radiusPanel,
        child: Column(
          children: [
            for (var i = 0; i < 5; i++)
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 14,
                ),
                decoration: i < 4
                    ? BoxDecoration(
                        border: Border(
                          bottom: BorderSide(color: kb.hairline, width: 0.5),
                        ),
                      )
                    : null,
                child: Row(
                  children: [
                    Icon(LucideIcons.fileText, size: 17, color: kb.ink2),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('文档标题占位文本', style: kb.uiTextStyle(fontSize: 14)),
                          const SizedBox(height: 4),
                          Text(
                            '个人空间 / 路径占位',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.ink2,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Text(
                      '2026-01-01',
                      style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class AllDocumentsListRow extends StatelessWidget {
  const AllDocumentsListRow({
    super.key,
    required this.item,
    required this.docPath,
    required this.compact,
    required this.isSelected,
    required this.showBottomBorder,
    required this.onToggleSelected,
    required this.onOpen,
    this.onPeek,
  });

  final Map<String, dynamic> item;
  final String docPath;
  final bool compact;
  final bool isSelected;
  final bool showBottomBorder;
  final ValueChanged<bool> onToggleSelected;
  final VoidCallback onOpen;
  final VoidCallback? onPeek;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final id = item['id'] as String;
    final title = item['title'] as String? ?? '';
    final displayTitle = title.isEmpty ? '无标题' : title;
    final date = DateTime.tryParse(item['updatedAt'] as String? ?? '')
        ?.toLocal();

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Material(
          color: isSelected ? kb.well : Colors.transparent,
          child: InkWell(
            hoverColor: kb.hover,
            splashFactory: NoSplash.splashFactory,
            onTap: onOpen,
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: compact ? 16 : 14,
                vertical: compact ? 13 : 11,
              ),
              child: Row(
                children: [
                  if (!compact) ...[
                    Semantics(
                      label: '选择$displayTitle',
                      checked: isSelected,
                      child: ShadCheckbox(
                        key: ValueKey('all-docs-check-$id'),
                        value: isSelected,
                        onChanged: onToggleSelected,
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  SizedBox(
                    width: 28,
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Icon(
                        LucideIcons.fileText,
                        size: 17,
                        color: isSelected ? kb.amber : kb.ink2,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          displayTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontWeight: FontWeight.w500,
                            fontSize: compact ? 15 : 14,
                            color: kb.ink,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          docPath,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (date != null) ...[
                    Text(
                      kbFormatIsoDate(date),
                      style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3),
                    ),
                    if (!compact && onPeek != null) const SizedBox(width: 6),
                  ],
                  if (!compact && onPeek != null)
                    DocumentIconButton(
                      tooltip: '预览 $displayTitle',
                      icon: LucideIcons.eye,
                      size: 28,
                      iconSize: 15,
                      onPressed: onPeek,
                    ),
                ],
              ),
            ),
          ),
        ),
        if (showBottomBorder)
          Padding(
            padding: EdgeInsets.only(left: compact ? 60 : 14),
            child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          ),
      ],
    );
  }
}

class AllDocumentsGridCard extends StatelessWidget {
  const AllDocumentsGridCard({
    super.key,
    required this.doc,
    required this.docPath,
    required this.compact,
    required this.isSelected,
    required this.onToggleSelected,
    required this.onOpen,
    this.onPeek,
  });

  final Map<String, dynamic> doc;
  final String docPath;
  final bool compact;
  final bool isSelected;
  final ValueChanged<bool> onToggleSelected;
  final VoidCallback onOpen;
  final VoidCallback? onPeek;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final id = '${doc['id']}';
    final title = '${doc['title'] ?? ''}';
    final displayTitle = title.isEmpty ? '无标题页面' : title;
    final updatedAt = doc['updatedAt'] as String?;
    final date = updatedAt == null ? null : DateTime.tryParse(updatedAt);

    return Material(
      color: isSelected ? kb.well : Colors.transparent,
      child: InkWell(
        hoverColor: kb.hover,
        splashFactory: NoSplash.splashFactory,
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  if (!compact) ...[
                    Semantics(
                      label: '选择$displayTitle',
                      checked: isSelected,
                      child: ShadCheckbox(
                        key: ValueKey('all-docs-check-$id'),
                        value: isSelected,
                        onChanged: onToggleSelected,
                      ),
                    ),
                    const SizedBox(width: 8),
                  ],
                  Icon(
                    LucideIcons.fileText,
                    size: 16,
                    color: isSelected ? kb.amber : kb.ink2,
                  ),
                  const Spacer(),
                  if (!compact && onPeek != null)
                    DocumentIconButton(
                      tooltip: '预览 $displayTitle',
                      icon: LucideIcons.eye,
                      size: 26,
                      iconSize: 14,
                      onPressed: onPeek,
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                displayTitle,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontWeight: FontWeight.w600,
                  fontSize: 15,
                  height: 1.35,
                  color: kb.ink,
                ),
              ),
              if (docPath.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  docPath,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                ),
              ],
              if (date != null) ...[
                const SizedBox(height: 10),
                Text(
                  kbFormatIsoDate(date),
                  style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink3),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
