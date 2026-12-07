// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_staggered_grid_view/flutter_staggered_grid_view.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/ui/core/ui_core.dart';

import 'capture_inbox_controller.dart';
import 'capture_repository.dart';
import 'capture_widgets.dart';

class CaptureInboxSearchField extends StatelessWidget {
  const CaptureInboxSearchField({
    super.key,
    required this.controller,
    this.expand = false,
  });

  final CaptureInboxController controller;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final capsuleBorder = OutlineInputBorder(
      borderRadius: kb.borderRadiusFull,
      borderSide: BorderSide(color: kb.rimFlat, width: 0.5),
    );
    final focusedBorder = OutlineInputBorder(
      borderRadius: kb.borderRadiusFull,
      borderSide: BorderSide(color: kb.amber, width: 1),
    );
    final field = Focus(
      canRequestFocus: false,
      onKeyEvent: controller.searchKeys,
      child: ValueListenableBuilder<TextEditingValue>(
        valueListenable: controller.search,
        builder: (context, value, _) => TextField(
          controller: controller.search,
          focusNode: controller.searchFocus,
          textInputAction: TextInputAction.search,
          onSubmitted: (_) => controller.applySearch(),
          style: kb.uiTextStyle(fontSize: 13, color: kb.ink),
          decoration: InputDecoration(
            labelText: '搜索',
            floatingLabelBehavior: FloatingLabelBehavior.never,
            isDense: true,
            filled: true,
            fillColor: kb.glass,
            border: capsuleBorder,
            enabledBorder: capsuleBorder,
            focusedBorder: focusedBorder,
            prefixIcon: Icon(LucideIcons.search, size: 14, color: kb.ink3),
            prefixIconConstraints: const BoxConstraints(
              minWidth: 34,
              minHeight: 32,
            ),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 8,
            ),
            errorText: !value.composing.isValid || value.composing.isCollapsed
                ? (value.text.trim().runes.length >
                          CaptureInboxController.maxSearchCodePoints
                      ? '搜索最多 200 字。'
                      : null)
                : null,
            suffixIcon: value.text.isEmpty
                ? null
                : IconButton(
                    icon: Icon(LucideIcons.x, size: 14, color: kb.ink2),
                    tooltip: '清空搜索',
                    onPressed: controller.clearSearch,
                    visualDensity: VisualDensity.compact,
                    constraints: const BoxConstraints(
                      minWidth: 26,
                      minHeight: 26,
                    ),
                    padding: EdgeInsets.zero,
                  ),
          ),
        ),
      ),
    );
    if (expand) return field;
    return SizedBox(width: 224, child: field);
  }
}

class CaptureInboxList extends StatelessWidget {
  const CaptureInboxList({
    super.key,
    required this.controller,
    required this.masonry,
    required this.reserveBottomSpace,
    required this.buildCard,
    this.compactGrouped = false,
    this.masonryColumns,
    this.horizontalPadding = 16.0,
    this.onRefresh,
  });

  final CaptureInboxController controller;
  final bool masonry;
  final bool reserveBottomSpace;
  final Widget Function(Map<String, dynamic>) buildCard;
  final bool compactGrouped;
  final int? masonryColumns;
  final double horizontalPadding;
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) {
    final safeBottom = MediaQuery.paddingOf(context).bottom;
    return LayoutBuilder(
      key: const ValueKey('capture-list'),
      builder: (context, constraints) {
        final width = (constraints.maxWidth - horizontalPadding * 2)
            .clamp(0.0, masonry ? 1080.0 : 760.0)
            .toDouble();
        final inset = (constraints.maxWidth - width) / 2;
        final bottomPadding = (reserveBottomSpace ? 76.0 : 20.0) + safeBottom;
        final scrollView = CustomScrollView(
          key: const PageStorageKey('capture-card-scroll'),
          physics: onRefresh != null
              ? const AlwaysScrollableScrollPhysics()
              : null,
          slivers: [
            SliverPadding(
              padding: EdgeInsets.fromLTRB(inset, 8, inset, bottomPadding),
              sliver: _captureCards(context, width),
            ),
            if (controller.hasNextPage)
              SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.only(bottom: 24 + safeBottom),
                  child: Center(
                    child: CaptureActionButton(
                      label: '加载更多',
                      busyLabel: '正在加载更多卡片',
                      busy: controller.loading,
                      onPressed: controller.loading
                          ? null
                          : () => controller.load(more: true),
                    ),
                  ),
                ),
              ),
          ],
        );
        if (onRefresh == null) return scrollView;
        return RefreshIndicator(onRefresh: onRefresh!, child: scrollView);
      },
    );
  }

  Widget _captureCards(BuildContext context, double width) {
    final items = controller.items;
    final kb = context.kb;
    if (items.isEmpty) {
      if (controller.loading) {
        return SliverToBoxAdapter(
          child: Semantics(
            label: '正在加载收集卡片',
            liveRegion: true,
            excludeSemantics: true,
            child: CaptureLoadingSkeleton(
              masonry: compactGrouped ? false : masonry,
              width: width,
            ),
          ),
        );
      }
      if (controller.listError case final error?) {
        return SliverToBoxAdapter(
          child: KbGlassPanel(
            radius: kb.radiusPanel,
            child: KbEmptyState(
              title: '加载收集卡片失败',
              description: error,
              action: CaptureActionButton(
                label: '重试',
                onPressed: controller.load,
              ),
            ),
          ),
        );
      }
      final filtered = controller.hasActiveFilter;
      return SliverToBoxAdapter(
        child: KbGlassPanel(
          radius: kb.radiusPanel,
          child: KbEmptyState(
            icon: filtered
                ? LucideIcons.search
                : controller.view == 'random'
                ? LucideIcons.shuffle
                : LucideIcons.inbox,
            title: filtered
                ? '没有匹配的收藏'
                : controller.view == 'random'
                ? '暂无可供漫步的收藏'
                : '这里还没有收集',
            description: filtered ? '试试其他关键词、类型或标签。' : '记录文字、链接或文件，稍后再整理',
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 56),
          ),
        ),
      );
    }

    if (compactGrouped) {
      final now = DateTime.now();
      final groups = <(String, List<Map<String, dynamic>>)>[];
      for (final item in items) {
        final card = Map<String, dynamic>.from(item as Map);
        final label = captureTimeGroup('${card['createdAt'] ?? ''}', now);
        if (groups.isEmpty || groups.last.$1 != label) {
          groups.add((label, <Map<String, dynamic>>[card]));
        } else {
          groups.last.$2.add(card);
        }
      }
      return SliverList.builder(
        itemCount: groups.length,
        itemBuilder: (context, index) {
          final (label, cards) = groups[index];
          return Padding(
            padding: EdgeInsets.only(top: index == 0 ? 4 : 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 0, 4, 8),
                  child: Semantics(
                    header: true,
                    child: Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: kb.ink2,
                      ),
                    ),
                  ),
                ),
                KbGlassPanel(
                  radius: kb.radiusPanel,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (var i = 0; i < cards.length; i++) ...[
                        buildCard(cards[i]),
                        if (i + 1 < cards.length)
                          Padding(
                            padding: const EdgeInsets.only(left: 60),
                            child: Divider(
                              height: 0.5,
                              thickness: 0.5,
                              color: kb.hairline,
                            ),
                          ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      );
    }

    if (masonry) {
      return SliverMasonryGrid.count(
        crossAxisCount:
            masonryColumns ?? (width >= 840 ? 3 : (width >= 540 ? 2 : 1)),
        crossAxisSpacing: 12,
        mainAxisSpacing: 2,
        childCount: items.length,
        itemBuilder: (context, index) =>
            buildCard(Map<String, dynamic>.from(items[index] as Map)),
      );
    }

    final now = DateTime.now();
    final rows = <(String?, Map<String, dynamic>)>[];
    String? previous;
    for (final item in items) {
      final card = Map<String, dynamic>.from(item as Map);
      final label = captureTimeGroup('${card['createdAt'] ?? ''}', now);
      rows.add((label == previous ? null : label, card));
      previous = label;
    }

    return SliverList.builder(
      itemCount: rows.length,
      itemBuilder: (context, index) {
        final (label, card) = rows[index];
        final tile = buildCard(card);
        if (label == null) return tile;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 14, 4, 8),
              child: Semantics(
                header: true,
                child: Text(
                  label,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: kb.ink2,
                  ),
                ),
              ),
            ),
            tile,
          ],
        );
      },
    );
  }
}
