// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

/// Status banner used inside [BlogTagManager] for warnings, errors, and confirmations.
class BlogTagNoticeBox extends StatelessWidget {
  const BlogTagNoticeBox({
    super.key,
    required this.text,
    required this.tone,
    this.actionWidget,
  });

  final String text;
  final KbStatusTone tone;
  final Widget? actionWidget;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (Color bg, Color fg, Color border, IconData icon) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        kb.danger.withValues(alpha: 0.28),
        LucideIcons.circleAlert,
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        kb.warning.withValues(alpha: 0.28),
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        kb.success.withValues(alpha: 0.28),
        LucideIcons.circleCheck,
      ),
      _ => (kb.well, kb.fgMuted, kb.hairline, LucideIcons.info),
    };
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: border, width: 0.5),
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 15, color: fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
          if (actionWidget != null) ...<Widget>[
            const SizedBox(width: 10),
            actionWidget!,
          ],
        ],
      ),
    );
  }
}

/// Tag search bar, paginated catalog list, and per-tag actions for [BlogTagManager].
class BlogTagCatalogSection extends StatelessWidget {
  const BlogTagCatalogSection({
    super.key,
    required this.query,
    required this.tags,
    required this.total,
    required this.page,
    required this.busy,
    required this.readingCatalog,
    required this.canSelectTag,
    required this.compact,
    required this.selectedSlug,
    required this.error,
    required this.needsRefresh,
    required this.noticeSuccess,
    required this.onSearchSubmit,
    required this.onSearchTap,
    required this.onRefresh,
    required this.onOpenTagAction,
    required this.onPreviousPage,
    required this.onNextPage,
  });

  final TextEditingController query;
  final List<dynamic> tags;
  final int total;
  final int page;
  final bool busy;
  final bool readingCatalog;
  final bool canSelectTag;
  final bool compact;
  final String? selectedSlug;
  final String? error;
  final bool needsRefresh;
  final bool noticeSuccess;
  final VoidCallback onSearchSubmit;
  final VoidCallback onSearchTap;
  final VoidCallback onRefresh;
  final void Function(Map raw, String action) onOpenTagAction;
  final VoidCallback onPreviousPage;
  final VoidCallback onNextPage;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: ShadInput(
                controller: query,
                leading: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
                placeholder: const Text('搜索标签'),
                onSubmitted: (_) => onSearchSubmit(),
              ),
            ),
            const SizedBox(width: 8),
            Tooltip(
              message: '搜索标签',
              child: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: !busy,
                onPressed: busy ? null : onSearchTap,
                leading: const Icon(LucideIcons.search, size: 13),
                child: const Text('搜索'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        if (error != null)
          BlogTagNoticeBox(
            text: error!,
            tone: needsRefresh
                ? KbStatusTone.warning
                : noticeSuccess
                ? KbStatusTone.success
                : KbStatusTone.danger,
            actionWidget: needsRefresh
                ? ShadButton(
                    size: ShadButtonSize.sm,
                    enabled: !busy,
                    onPressed: busy ? null : onRefresh,
                    child: const Text('重新读取并核对'),
                  )
                : null,
          ),
        if (readingCatalog && tags.isEmpty)
          KbSkeleton(
            enabled: true,
            child: SettingsGroup(
              title: '全部标签',
              children: <Widget>[
                for (var i = 0; i < 3; i++)
                  const SettingsRow(
                    title: '#标签加载中',
                    description: 'tag-slug · 3 篇',
                    trailing: SizedBox(width: 88, height: 26),
                  ),
              ],
            ),
          )
        else if (tags.isEmpty && error == null)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: KbGlassPanel(
              radius: kb.radiusPanel,
              enableBlur: false,
              child: const KbEmptyState(
                icon: LucideIcons.tag,
                title: '暂无标签',
                description: '在文章发布资料中添加标签后，会显示在这里。',
              ),
            ),
          )
        else if (tags.isNotEmpty)
          SettingsGroup(
            title: '标签目录',
            trailing: readingCatalog
                ? KbLoadingStatus(
                    '正在更新…',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  )
                : null,
            children: <Widget>[
              for (final raw in tags.whereType<Map>())
                _buildTagRow(context, raw),
            ],
          ),
        Row(
          children: <Widget>[
            if (readingCatalog)
              KbLoadingStatus(
                '正在读取标签…',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              )
            else
              Text(
                '共 $total 个标签',
                style: kb
                    .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                    .copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
              ),
            const Spacer(),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: !busy && page > 1,
              onPressed: busy || page <= 1 ? null : onPreviousPage,
              child: const Text('上一页'),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Text(
                '$page',
                style: kb
                    .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                    .copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
              ),
            ),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: !busy && page * 50 < total,
              onPressed: busy || page * 50 >= total ? null : onNextPage,
              child: const Text('下一页'),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildTagRow(BuildContext context, Map raw) {
    final kb = context.kb;
    return SettingsRow(
      key: ValueKey('blog-tag-${raw['slug']}'),
      leading: Icon(
        LucideIcons.hash,
        size: 15,
        color: selectedSlug == raw['slug'] ? kb.amber : kb.fgMuted,
      ),
      title: '#${raw['name']}',
      description: '${raw['slug']} · ${raw['count']} 篇',
      onTap: canSelectTag ? () => onOpenTagAction(raw, 'inspect') : null,
      trailing: compact
          ? PopupMenuButton<String>(
              key: ValueKey('blog-tag-menu-${raw['slug']}'),
              tooltip: '标签操作',
              enabled: canSelectTag,
              padding: EdgeInsets.zero,
              icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
              onSelected: (value) => onOpenTagAction(raw, value),
              itemBuilder: (menuContext) => <PopupMenuEntry<String>>[
                kbPopupMenuItem<String>(
                  menuContext,
                  value: 'inspect',
                  icon: LucideIcons.fileText,
                  label: '关联文章',
                ),
                kbPopupMenuItem<String>(
                  menuContext,
                  value: 'rename',
                  icon: LucideIcons.pencil,
                  label: '重命名',
                ),
                kbPopupMenuItem<String>(
                  menuContext,
                  value: 'merge',
                  icon: LucideIcons.gitMerge,
                  label: '合并',
                ),
                kbPopupMenuItem<String>(
                  menuContext,
                  value: 'remove',
                  icon: LucideIcons.trash2,
                  label: '移除',
                  destructive: true,
                ),
              ],
            )
          : Wrap(
              spacing: 2,
              children: <Widget>[
                Tooltip(
                  message: '查看关联文章',
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    enabled: canSelectTag,
                    onPressed: canSelectTag
                        ? () => onOpenTagAction(raw, 'inspect')
                        : null,
                    child: const Text('关联文章'),
                  ),
                ),
                Tooltip(
                  message: '重命名',
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    enabled: canSelectTag,
                    onPressed: canSelectTag
                        ? () => onOpenTagAction(raw, 'rename')
                        : null,
                    child: const Text('重命名'),
                  ),
                ),
                Tooltip(
                  message: '合并',
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    enabled: canSelectTag,
                    onPressed: canSelectTag
                        ? () => onOpenTagAction(raw, 'merge')
                        : null,
                    child: const Text('合并'),
                  ),
                ),
                Tooltip(
                  message: '移除',
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    enabled: canSelectTag,
                    foregroundColor: kb.danger,
                    hoverForegroundColor: kb.danger,
                    onPressed: canSelectTag
                        ? () => onOpenTagAction(raw, 'remove')
                        : null,
                    child: const Text('移除'),
                  ),
                ),
              ],
            ),
    );
  }
}
