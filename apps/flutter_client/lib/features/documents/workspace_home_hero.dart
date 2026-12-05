// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../ui/core/ui_core.dart';
import 'workspace_activity.dart';
import 'workspace_activity_data.dart';

class WorkspaceHomeMobileTopBar extends StatelessWidget {
  const WorkspaceHomeMobileTopBar({
    super.key,
    required this.drawer,
    this.onQuickCapture,
    this.onSearch,
  });

  final WorkspaceMobileDrawerScope drawer;
  final VoidCallback? onQuickCapture;
  final VoidCallback? onSearch;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 4),
      child: Row(
        children: [
          Semantics(
            button: true,
            label: '打开导航栏',
            child: Tooltip(
              message: '打开导航栏',
              child: GestureDetector(
                key: const ValueKey('mobile-drawer-open-button'),
                behavior: HitTestBehavior.opaque,
                onTap: drawer.openDrawer,
                child: KbGlassCapsule(
                  height: 44,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(LucideIcons.bookOpen, size: 15, color: kb.amber),
                      const SizedBox(width: 8),
                      Text(
                        'DontsKb',
                        style: kb.uiTextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                          color: kb.ink,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const Spacer(),
          if (onQuickCapture != null)
            KbGlassCircleButton(
              tooltip: '随手记',
              icon: LucideIcons.penLine,
              size: 44,
              iconSize: 19,
              onPressed: onQuickCapture,
            )
          else if (onSearch != null)
            KbGlassCircleButton(
              tooltip: '搜索',
              icon: LucideIcons.search,
              size: 44,
              iconSize: 19,
              onPressed: onSearch,
            ),
        ],
      ),
    );
  }
}

class WorkspaceHomeHero extends StatelessWidget {
  const WorkspaceHomeHero({
    super.key,
    required this.now,
    required this.compact,
    required this.activityState,
    this.username,
    this.recentPages,
    this.captureTotal,
  });

  final DateTime now;
  final bool compact;
  final WorkspaceActivityStateSnapshot activityState;
  final String? username;
  final List<Map>? recentPages;
  final int? captureTotal;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final greeting = now.hour < 12
        ? '早上好'
        : now.hour < 18
        ? '下午好'
        : '晚上好';
    final weekday = ['一', '二', '三', '四', '五', '六', '日'][now.weekday - 1];
    final eyebrowTitle = username == null || username!.isEmpty
        ? greeting
        : '$greeting，$username';
    final dateText = '${activityDateLabel(now)} · 星期$weekday';

    final summary = activityState.summary;
    final loadingActivity = activityState.loading && summary == null;
    final activeDays = summary?.activeDays;
    final editedPages = summary?.counts.editedPages;
    final newCaptures = summary?.counts.newCaptures;
    final rangeLabel =
        (activityState.summaryRange ?? activityState.range).label;

    final String statement;
    if (loadingActivity) {
      statement = '正在整理你的写作节奏…';
    } else if (activityState.hasError && summary == null) {
      statement = '随时继续落笔与整理';
    } else if (editedPages != null || newCaptures != null) {
      final parts = <String>[
        if (editedPages != null && editedPages > 0) '编辑 $editedPages 篇',
        if (newCaptures != null && newCaptures > 0) '收集 $newCaptures 条',
      ];
      statement = parts.isEmpty
          ? '准备好写下新的想法'
          : '近 $rangeLabel${parts.join('，')}';
    } else if (recentPages != null && recentPages!.isNotEmpty) {
      statement = '近期更新 ${recentPages!.length} 篇，随时继续落笔';
    } else {
      statement = '安静写作、随时收集';
    }

    final latestTitle = recentPages != null && recentPages!.isNotEmpty
        ? (kbNonEmptyString(recentPages!.first['title']) ?? '无标题')
        : null;
    final String note;
    if (captureTotal != null && captureTotal! > 0) {
      note = '收集箱有 $captureTotal 条待整理';
    } else if (latestTitle != null) {
      note = '上次编辑：$latestTitle';
    } else {
      note = '让知识在安静与秩序中自然沉淀';
    }

    Widget? figureWidget;
    if (loadingActivity) {
      figureWidget = KbSkeleton(
        enabled: true,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          width: 112,
          height: compact ? 58 : 62,
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusTile,
          ),
        ),
      );
    } else if (activeDays != null) {
      figureWidget = KbFigure(
        size: KbFigureSize.hero,
        compact: compact,
        digitSize: compact ? 60 : 64,
        unitSize: compact ? 24 : 26,
        value: '$activeDays',
        unit: '天',
      );
    } else if (!activityState.hasError && recentPages != null) {
      figureWidget = KbFigure(
        size: KbFigureSize.hero,
        compact: compact,
        digitSize: compact ? 60 : 64,
        unitSize: compact ? 24 : 26,
        value: '${recentPages!.length}',
        unit: '篇',
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Expanded(
              child: Text(
                eyebrowTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: compact ? 16 : 17,
                  fontWeight: FontWeight.w600,
                  height: 1.3,
                  color: kb.ink2,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Text(
              dateText,
              style: kb.tabularTextStyle(
                fontSize: compact ? 12.5 : 14,
                color: kb.ink2,
              ),
            ),
          ],
        ),
        if (figureWidget != null) ...[const SizedBox(height: 2), figureWidget],
        SizedBox(height: compact ? 4 : 6),
        Text(
          statement,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: compact ? 18 : 20,
            fontWeight: FontWeight.w600,
            height: 1.3,
            color: kb.ink,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          note,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: compact ? 13.5 : 15,
            fontWeight: FontWeight.w400,
            height: 1.35,
            color: kb.ink2,
          ),
        ),
      ],
    );
  }
}
