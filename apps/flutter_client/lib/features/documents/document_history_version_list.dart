// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

class DocumentHistoryVersionList extends StatelessWidget {
  const DocumentHistoryVersionList({
    super.key,
    required this.fullWidth,
    required this.items,
    required this.selectedRevision,
    required this.loading,
    required this.cursor,
    required this.error,
    required this.onSelect,
    required this.onLoadMore,
  });

  final bool fullWidth;
  final List<dynamic> items;
  final int? selectedRevision;
  final bool loading;
  final String? cursor;
  final String? error;
  final ValueChanged<int> onSelect;
  final VoidCallback onLoadMore;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      width: fullWidth ? null : 256,
      decoration: BoxDecoration(
        color: fullWidth ? Colors.transparent : kb.well.withValues(alpha: 0.45),
        border: fullWidth
            ? null
            : Border(right: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: ListView(
        padding: const EdgeInsets.all(10),
        children: [
          for (final item in items)
            _VersionRow(
              title: '修订 ${item['revision']} · ${item['title'] ?? '无标题'}',
              savedAt: '${item['savedAt'] ?? ''}',
              selected: selectedRevision == item['revision'],
              onTap: () => onSelect(item['revision'] as int),
            ),
          if (loading)
            KbSkeleton(
              enabled: true,
              child: Column(
                children: [
                  for (var i = 0; i < 3; i++)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 8,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('修订版本标题占位', style: kb.uiTextStyle(fontSize: 13)),
                          const SizedBox(height: 4),
                          Text(
                            '2026-01-01 12:00',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              color: kb.fgMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            )
          else if (cursor != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: onLoadMore,
                child: const Text('加载更多'),
              ),
            ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: onLoadMore,
                child: Text('$error，点击重试'),
              ),
            ),
        ],
      ),
    );
  }
}

class _VersionRow extends StatefulWidget {
  const _VersionRow({
    required this.title,
    required this.savedAt,
    required this.selected,
    required this.onTap,
  });

  final String title;
  final String savedAt;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_VersionRow> createState() => _VersionRowState();
}

class _VersionRowState extends State<_VersionRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.well
                  : (_hovered ? kb.hover : Colors.transparent),
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.selected) ...[
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: kb.amber,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: widget.selected
                              ? FontWeight.w600
                              : FontWeight.w500,
                          color: kb.ink,
                        ),
                      ),
                      if (widget.savedAt.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          kbFormatChineseDateTime(widget.savedAt),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.tabularTextStyle(
                            fontSize: 11.5,
                            color: kb.ink2,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
