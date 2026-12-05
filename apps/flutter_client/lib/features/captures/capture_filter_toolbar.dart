// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_inbox_controller.dart';
import 'capture_inbox_views.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Filter bar displaying mobile chips or desktop view/kind/tag controls.
class CaptureFilterToolbar extends StatelessWidget {
  const CaptureFilterToolbar({
    super.key,
    required this.inbox,
    required this.sidebarVisible,
  });

  final CaptureInboxController inbox;
  final bool sidebarVisible;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (isCompactViewport(context)) {
      const mobileViews = <(String, String)>[
        ('all', '全部'),
        ('pinned', '星标'),
        ('random', '随便看看'),
        ('archived', '归档'),
      ];
      final activeTag = inbox.tagFilter.text.trim();
      final activeKind = inbox.kind;
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            CaptureInboxSearchField(controller: inbox, expand: true),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (value, label) in mobileViews) ...[
                    CaptureTagChip(
                      label: label,
                      prefix: '',
                      active: inbox.view == value,
                      onTap: () =>
                          inbox.setFilters(view: value, clearSelection: true),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (inbox.view == 'trashed') ...[
                    CaptureTagChip(
                      label: '回收站',
                      prefix: '',
                      active: true,
                      deleteTooltip: '退出回收站视图',
                      onDelete: () =>
                          inbox.setFilters(view: 'all', clearSelection: true),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (activeKind.isNotEmpty) ...[
                    CaptureTagChip(
                      label: captureKindLabel(activeKind),
                      prefix: '',
                      active: true,
                      deleteTooltip: '清除类型筛选',
                      onDelete: () => inbox.setFilters(kind: ''),
                    ),
                    const SizedBox(width: 6),
                  ],
                  if (activeTag.isNotEmpty)
                    CaptureTagChip(
                      label: activeTag,
                      active: true,
                      deleteTooltip: '清除标签筛选',
                      onDelete: () => inbox.setFilters(tag: ''),
                    ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (!sidebarVisible)
            KbSelect<String>(
              key: const ValueKey('capture-view-select'),
              variant: KbSelectVariant.glass,
              expanded: false,
              minWidth: 96,
              value: inbox.view,
              semanticLabel: '收集视图筛选',
              options: const <KbSelectOption<String>>[
                KbSelectOption<String>(value: 'all', label: '全部'),
                KbSelectOption<String>(value: 'pinned', label: '置顶'),
                KbSelectOption<String>(value: 'random', label: '随便看看'),
                KbSelectOption<String>(value: 'archived', label: '归档'),
                KbSelectOption<String>(value: 'trashed', label: '回收站'),
              ],
              onChanged: (v) {
                if (v != null) {
                  inbox.setFilters(view: v, clearSelection: true);
                }
              },
            ),
          if (!sidebarVisible)
            KbSelect<String>(
              key: const ValueKey('capture-kind-select'),
              variant: KbSelectVariant.glass,
              expanded: false,
              minWidth: 104,
              value: inbox.kind,
              semanticLabel: '收集类型筛选',
              options: const <KbSelectOption<String>>[
                KbSelectOption<String>(value: '', label: '所有类型'),
                KbSelectOption<String>(value: 'note', label: '文字'),
                KbSelectOption<String>(value: 'link', label: '链接'),
                KbSelectOption<String>(value: 'quote', label: '引用'),
                KbSelectOption<String>(value: 'image', label: '图片'),
              ],
              onChanged: (v) => inbox.setFilters(kind: v ?? ''),
            ),
          CaptureInboxSearchField(controller: inbox),
          if (!sidebarVisible)
            SizedBox(
              width: 136,
              child: TextField(
                controller: inbox.tagFilter,
                onSubmitted: (_) => inbox.applySearch(refresh: true),
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink),
                decoration: InputDecoration(
                  labelText: '标签',
                  floatingLabelBehavior: FloatingLabelBehavior.never,
                  isDense: true,
                  filled: true,
                  fillColor: kb.glass,
                  border: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.rimFlat, width: 0.5),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.rimFlat, width: 0.5),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: kb.borderRadiusFull,
                    borderSide: BorderSide(color: kb.amber, width: 1),
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                ),
              ),
            ),
          if (!sidebarVisible)
            IconButton(
              onPressed: () => inbox.applySearch(refresh: true),
              icon: Icon(LucideIcons.search, size: 15, color: kb.ink2),
              tooltip: '应用筛选',
              visualDensity: VisualDensity.compact,
              constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
              padding: EdgeInsets.zero,
            ),
        ],
      ),
    );
  }
}
