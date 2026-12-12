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
                        'DontsApp',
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
  });

  final DateTime now;
  final bool compact;
  final WorkspaceActivityStateSnapshot activityState;
  final String? username;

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
    final counts = summary?.counts;
    final range = activityState.summaryRange ?? activityState.range;
    final parts = [
      if (counts?.editedPages case final int pages when pages > 0)
        '编辑 $pages 篇',
      if (counts?.newCaptures case final int captures when captures > 0)
        '收集 $captures 条',
    ];
    final statement = parts.isEmpty
        ? ''
        : '${range == WorkspaceActivityRange.all ? '累计' : '近 ${range.label}'}${parts.join('，')}';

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
                  fontSize: compact ? 21 : 26,
                  fontWeight: FontWeight.w600,
                  height: 1.3,
                  color: kb.ink,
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
        const SizedBox(height: 4),
        Text(
          statement,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: compact ? 13 : 14,
            height: 1.35,
            color: kb.ink2,
          ),
        ),
      ],
    );
  }
}
