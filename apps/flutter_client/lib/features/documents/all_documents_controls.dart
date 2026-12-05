// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

class AllDocumentsToolbar extends StatelessWidget {
  const AllDocumentsToolbar({
    super.key,
    required this.compact,
    required this.filter,
    required this.byTitle,
    required this.grid,
    required this.tags,
    required this.tagId,
    required this.tagsUnavailable,
    required this.onFilterChanged,
    required this.onByTitleChanged,
    required this.onGridChanged,
    required this.onSelectTag,
    required this.onRetryTags,
  });

  final bool compact;
  final TextEditingController filter;
  final bool byTitle;
  final bool grid;
  final List<dynamic> tags;
  final String? tagId;
  final bool tagsUnavailable;
  final VoidCallback onFilterChanged;
  final ValueChanged<bool> onByTitleChanged;
  final ValueChanged<bool> onGridChanged;
  final ValueChanged<String?> onSelectTag;
  final VoidCallback onRetryTags;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    Widget filterInput() => ShadInput(
      key: const ValueKey('all-docs-filter'),
      controller: filter,
      onChanged: (_) => onFilterChanged(),
      placeholder: const Text('按标题或路径筛选…'),
      decoration: ShadDecoration(
        color: kb.glass,
        shadows: kb.shadowGlass,
        border: ShadBorder.all(
          radius: kb.borderRadiusFull,
          color: kb.rimFlat,
          width: 0.5,
        ),
        focusedBorder: ShadBorder.all(
          radius: kb.borderRadiusFull,
          color: kb.amber,
          width: 1,
        ),
      ),
      leading: Padding(
        padding: const EdgeInsets.only(right: 4),
        child: Icon(LucideIcons.search, size: 14, color: kb.ink3),
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (compact) ...[filterInput(), const SizedBox(height: 10)],
        Wrap(
          spacing: 10,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (!compact) SizedBox(width: 260, child: filterInput()),
            DocumentSegmentedToggle<bool>(
              value: byTitle,
              options: const [
                (value: false, label: '最近更新', enabled: true),
                (value: true, label: '按标题', enabled: true),
              ],
              onChanged: onByTitleChanged,
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                DocumentIconButton(
                  onPressed: () => onGridChanged(false),
                  icon: LucideIcons.list,
                  active: !grid,
                  tooltip: '列表视图',
                ),
                const SizedBox(width: 4),
                DocumentIconButton(
                  onPressed: () => onGridChanged(true),
                  icon: LucideIcons.layoutGrid,
                  active: grid,
                  tooltip: '卡片视图',
                ),
              ],
            ),
          ],
        ),
        if (tags.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                _TagPill(
                  label: '全部',
                  active: tagId == null,
                  onTap: () => onSelectTag(null),
                ),
                for (final tag in tags)
                  _TagPill(
                    label: '#${tag['name']}',
                    active: tagId == tag['id'],
                    onTap: () => onSelectTag(tag['id'] as String),
                  ),
              ],
            ),
          ),
        if (tagsUnavailable)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: onRetryTags,
              child: const Text('标签暂时无法加载，点击重试'),
            ),
          ),
      ],
    );
  }
}

class AllDocumentsSelectionBar extends StatelessWidget {
  const AllDocumentsSelectionBar({
    super.key,
    required this.selectedCount,
    required this.onClear,
    this.onOpenSelected,
  });

  final int selectedCount;
  final VoidCallback onClear;
  final VoidCallback? onOpenSelected;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: KbGlassCapsule(
        material: KbGlassMaterial.chrome,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '已选择 $selectedCount 篇',
              style: kb.tabularTextStyle(
                color: kb.ink2,
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(width: 8),
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: onClear,
              child: const Text('清除'),
            ),
            if (onOpenSelected != null)
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: onOpenSelected,
                child: const Text('打开所选'),
              ),
          ],
        ),
      ),
    );
  }
}

class _TagPill extends StatelessWidget {
  const _TagPill({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: active ? kb.segmentThumb : kb.well,
            borderRadius: kb.borderRadiusFull,
            border: active ? Border.all(color: kb.rimFlat, width: 0.5) : null,
            boxShadow: active ? kb.shadowSegment : const <BoxShadow>[],
          ),
          child: Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              color: active ? kb.ink : kb.ink2,
            ),
          ),
        ),
      ),
    );
  }
}
