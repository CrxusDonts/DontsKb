// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_inbox_controller.dart';
import 'capture_inbox_views.dart';
import 'capture_models.dart';
import 'capture_widgets.dart';

/// Filter bar displaying single-row mobile pills + `[筛选]` trigger or desktop
/// view/kind/tag controls.
class CaptureFilterToolbar extends StatelessWidget {
  const CaptureFilterToolbar({
    super.key,
    required this.inbox,
    required this.viewportMode,
    required this.sidebarVisible,
    this.onOpenMobileFilterSheet,
  });

  final CaptureInboxController inbox;
  final CaptureViewportMode viewportMode;
  final bool sidebarVisible;
  final VoidCallback? onOpenMobileFilterSheet;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (viewportMode.isTouchLayout) {
      const mobileViews = <(String, String)>[
        ('all', '全部'),
        ('pinned', '星标'),
        ('random', '随便看看'),
        ('archived', '归档'),
      ];
      final activeQuery = inbox.appliedSearch;
      final activeTag = inbox.tagFilter.text.trim();
      final activeKind = inbox.kind;
      final hasActiveFilter = inbox.hasActiveFilter;
      final horizontalPad = viewportMode == CaptureViewportMode.foldableWide
          ? const EdgeInsets.fromLTRB(12, 2, 10, 2)
          : const EdgeInsets.fromLTRB(16, 2, 12, 2);

      return SizedBox(
        key: const ValueKey('capture-mobile-filter-row'),
        height: 40,
        child: Padding(
          padding: horizontalPad,
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      for (final (value, label) in mobileViews) ...[
                        _MobileViewPill(
                          key: ValueKey('capture-mobile-view-$value'),
                          label: label,
                          active: inbox.view == value,
                          onTap: () => inbox.setFilters(
                            view: value,
                            clearSelection: true,
                          ),
                        ),
                        const SizedBox(width: 6),
                        if (value == 'random' && inbox.view == 'random') ...[
                          _MobileRandomRefreshPill(
                            loading: inbox.loading,
                            onTap: () => inbox.applySearch(refresh: true),
                          ),
                          const SizedBox(width: 6),
                        ],
                      ],
                      if (inbox.view == 'trashed') ...[
                        CaptureTagChip(
                          label: '回收站',
                          prefix: '',
                          active: true,
                          deleteTooltip: '退出回收站视图',
                          onDelete: () => inbox.setFilters(
                            view: 'all',
                            clearSelection: true,
                          ),
                        ),
                        const SizedBox(width: 6),
                      ],
                      if (activeQuery.isNotEmpty) ...[
                        CaptureTagChip(
                          key: const ValueKey(
                            'capture-mobile-active-query-chip',
                          ),
                          label: _truncateQuery(activeQuery),
                          prefix: '',
                          active: true,
                          deleteTooltip: '清除关键词筛选',
                          onDelete: () =>
                              inbox.clearSearch(requestFocus: false),
                        ),
                        const SizedBox(width: 6),
                      ],
                      if (activeKind.isNotEmpty) ...[
                        CaptureTagChip(
                          key: const ValueKey(
                            'capture-mobile-active-kind-chip',
                          ),
                          label: captureFilterKindLabel(activeKind),
                          prefix: '',
                          active: true,
                          deleteTooltip: '清除类型筛选',
                          onDelete: () => inbox.setFilters(kind: ''),
                        ),
                        const SizedBox(width: 6),
                      ],
                      if (activeTag.isNotEmpty)
                        CaptureTagChip(
                          key: const ValueKey('capture-mobile-active-tag-chip'),
                          label: activeTag,
                          active: true,
                          deleteTooltip: '清除标签筛选',
                          onDelete: () => inbox.setFilters(tag: ''),
                        ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 6),
              _MobileFilterTriggerButton(
                hasActiveFilter: hasActiveFilter,
                onPressed: onOpenMobileFilterSheet,
              ),
            ],
          ),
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

  static String _truncateQuery(String query) {
    final runes = query.runes;
    if (runes.length <= 12) return '“$query”';
    return '“${String.fromCharCodes(runes.take(12))}…”';
  }
}

class _MobileViewPill extends StatelessWidget {
  const _MobileViewPill({
    super.key,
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
    return Semantics(
      button: true,
      selected: active,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          height: 30,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? kb.segmentThumb : kb.glassChrome,
            borderRadius: kb.borderRadiusFull,
            border: Border.all(
              color: active ? kb.rimFlat : kb.hairline.withValues(alpha: 0.65),
              width: 0.5,
            ),
            boxShadow: active ? kb.shadowSegment : const <BoxShadow>[],
          ),
          child: Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 13,
              fontWeight: active ? FontWeight.w600 : FontWeight.w500,
              height: 1.2,
              color: active ? kb.amber : kb.ink2,
            ),
          ),
        ),
      ),
    );
  }
}

class _MobileRandomRefreshPill extends StatelessWidget {
  const _MobileRandomRefreshPill({required this.loading, required this.onTap});

  final bool loading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      enabled: !loading,
      label: '换一批',
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: loading ? null : onTap,
        child: Container(
          key: const ValueKey('capture-mobile-random-refresh'),
          height: 30,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusFull,
            border: Border.all(color: kb.rimFlat, width: 0.5),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                LucideIcons.shuffle,
                size: 13,
                color: loading ? kb.ink3 : kb.ink2,
              ),
              const SizedBox(width: 4),
              Text(
                '换一批',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  height: 1.2,
                  color: loading ? kb.ink3 : kb.ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MobileFilterTriggerButton extends StatelessWidget {
  const _MobileFilterTriggerButton({
    required this.hasActiveFilter,
    required this.onPressed,
  });

  final bool hasActiveFilter;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: '筛选',
      child: Semantics(
        button: true,
        label: hasActiveFilter ? '筛选（已启用筛选条件）' : '筛选',
        child: GestureDetector(
          key: const ValueKey('capture-mobile-filter-button'),
          behavior: HitTestBehavior.opaque,
          onTap: onPressed,
          child: SizedBox(
            width: 36,
            height: 36,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Center(
                  child: Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: hasActiveFilter ? kb.accentSoft : kb.glassChrome,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: hasActiveFilter
                            ? kb.amber.withValues(alpha: 0.4)
                            : kb.rimFlat,
                        width: 0.5,
                      ),
                    ),
                    child: Icon(
                      LucideIcons.slidersHorizontal,
                      size: 16,
                      color: hasActiveFilter ? kb.amber : kb.ink2,
                    ),
                  ),
                ),
                if (hasActiveFilter)
                  Positioned(
                    top: 3,
                    right: 3,
                    child: Container(
                      key: const ValueKey('capture-mobile-filter-active-dot'),
                      width: 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: kb.amber,
                        shape: BoxShape.circle,
                        border: Border.all(color: kb.canvas, width: 1),
                      ),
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
