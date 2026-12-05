// ignore: deprecated_member_use
import 'package:flutter/material.dart' show Colors;
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';

import 'blog_api.dart';
import 'blog_post_catalog.dart';

class BlogPostPane extends StatelessWidget {
  const BlogPostPane({
    super.key,
    required this.catalog,
    required this.editable,
    required this.publicPath,
    required this.onOpenPublicPage,
    required this.onOpenDocument,
    required this.onSelectSource,
    required this.onWithdraw,
  });

  final BlogPostCatalog catalog;
  final bool editable;
  final String? Function(Map?) publicPath;
  final void Function(String) onOpenPublicPage;
  final void Function(String)? onOpenDocument;
  final void Function(String) onSelectSource;
  final void Function(Map) onWithdraw;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: catalog,
    builder: (context, _) => _build(context),
  );

  String? _formatPublishTime(Object? raw) {
    if (raw is! String || raw.trim().isEmpty) return null;
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) return raw.trim();
    final local = parsed.toLocal();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${local.year}年${local.month}月${local.day}日 '
        '${two(local.hour)}:${two(local.minute)}';
  }

  Widget _postFilters(BuildContext context) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final searchField = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            ShadInput(
              key: const ValueKey('blog-post-search'),
              controller: catalog.query,
              leading: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
              placeholder: const Text('搜索文章标题'),
              onSubmitted: (_) => catalog.search(),
            ),
            if (catalog.queryTooLong)
              Padding(
                padding: const EdgeInsets.only(top: 4, left: 2),
                child: Text(
                  '搜索内容最多 100 个字符。',
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger),
                ),
              ),
          ],
        );
        final statusField = Semantics(
          label: '文章状态',
          child: ShadSelect<BlogPostStatus>(
            key: const ValueKey('blog-post-status'),
            controller: catalog.statusController,
            initialValue: catalog.status,
            minWidth: 132,
            onChanged: catalog.selectStatus,
            selectedOptionBuilder: (context, value) =>
                Text(BlogPostCatalog.statusLabels[value]!),
            options: <Widget>[
              for (final entry in BlogPostCatalog.statusLabels.entries)
                ShadOption<BlogPostStatus>(
                  value: entry.key,
                  child: Text(entry.value),
                ),
            ],
          ),
        );
        if (constraints.maxWidth < 460) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              searchField,
              const SizedBox(height: 8),
              statusField,
            ],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(child: searchField),
            const SizedBox(width: 12),
            statusField,
          ],
        );
      },
    );
  }

  Widget _postRow(BuildContext context, Map item) {
    final kb = context.kb;
    final sourceDoc = item['sourceDocumentId'] as String?;
    final publicPath = this.publicPath(item);
    final status = item['currentVersionId'] != null
        ? BlogPostStatus.published
        : item['fixedSlug'] != null
        ? BlogPostStatus.withdrawn
        : BlogPostStatus.unpublished;
    final statusTone = switch (status) {
      BlogPostStatus.published => KbStatusTone.success,
      BlogPostStatus.withdrawn => KbStatusTone.warning,
      BlogPostStatus.unpublished || BlogPostStatus.all => KbStatusTone.neutral,
    };
    final publishedTime = _formatPublishTime(item['publishedAt']);
    final tags = (item['metadata']['tags'] as List? ?? const [])
        .whereType<Map>()
        .map((tag) => '#${tag['name']}')
        .toList();
    final metaParts = <String>[
      if (publishedTime != null) '发布于 $publishedTime',
      if (tags.isNotEmpty) tags.join(' '),
    ];
    return _BlogPostRowTile(
      key: ValueKey('blog-post-row-${item['id']}'),
      onTap: !editable || sourceDoc == null
          ? null
          : () => onSelectSource(sourceDoc),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          Flexible(
                            child: Text(
                              '${item['metadata']['title']}',
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w500,
                                color: kb.fg,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          KbStatusPill(
                            label: BlogPostCatalog.statusLabels[status]!,
                            tone: statusTone,
                          ),
                        ],
                      ),
                      if (metaParts.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 3),
                        Text(
                          metaParts.join(' · '),
                          style: kb
                              .uiTextStyle(fontSize: 11.5, color: kb.fgMuted)
                              .copyWith(
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (sourceDoc != null)
                  Icon(LucideIcons.chevronRight, size: 15, color: kb.fgFaint),
              ],
            ),
            if (publicPath != null ||
                (sourceDoc != null && onOpenDocument != null) ||
                status == BlogPostStatus.published) ...<Widget>[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  if (publicPath != null)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () => onOpenPublicPage(publicPath),
                      leading: const Icon(LucideIcons.externalLink, size: 12.5),
                      child: const Text('打开公开页面'),
                    ),
                  if (sourceDoc != null && onOpenDocument != null)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () => onOpenDocument!(sourceDoc),
                      leading: const Icon(LucideIcons.fileText, size: 12.5),
                      child: const Text('打开源页面'),
                    ),
                  if (status == BlogPostStatus.published)
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      enabled:
                          editable && !catalog.loading && catalog.error == null,
                      foregroundColor: kb.danger,
                      hoverForegroundColor: kb.danger,
                      onPressed:
                          !editable || catalog.loading || catalog.error != null
                          ? null
                          : () => onWithdraw(item),
                      leading: const Icon(LucideIcons.undo2, size: 12.5),
                      child: const Text('撤回'),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Expanded(
          child: SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(
              compact ? 16 : 36,
              compact ? 18 : 28,
              compact ? 16 : 36,
              compact ? 108 : 28,
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      '文章管理',
                      style: kb.uiTextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w700,
                        height: 1.25,
                        letterSpacing: -0.35,
                        color: kb.fg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '筛选文章状态与标题，管理每篇文章的公开信息与附件下载权限。',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.5,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(height: 20),
                    _postFilters(context),
                    const SizedBox(height: 14),
                    if (catalog.error case final issue?)
                      Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: kb.dangerTint,
                          borderRadius: kb.borderRadiusTile,
                          border: Border.all(
                            color: kb.danger.withValues(alpha: 0.28),
                            width: 0.5,
                          ),
                        ),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              LucideIcons.circleAlert,
                              size: 15,
                              color: kb.danger,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                issue,
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.danger,
                                ),
                              ),
                            ),
                            ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: catalog.reload,
                              child: const Text('重试读取文章'),
                            ),
                          ],
                        ),
                      )
                    else if (catalog.loading && catalog.posts.isEmpty)
                      KbSkeleton(
                        enabled: true,
                        child: SettingsGroup(
                          title: '文章列表',
                          children: <Widget>[
                            for (var i = 0; i < 3; i++)
                              const SettingsRow(
                                title: '正在加载已发布文章标题',
                                description: '发布于 2026年11月24日 12:00',
                                trailing: SizedBox(width: 56, height: 22),
                              ),
                          ],
                        ),
                      )
                    else if (!catalog.loading && catalog.posts.isEmpty)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 14),
                        child: KbGlassPanel(
                          radius: kb.radiusPanel,
                          enableBlur: false,
                          child: const KbEmptyState(
                            icon: LucideIcons.fileText,
                            title: '没有符合当前条件的文章。',
                            description: '调整筛选条件，或从知识库页面中进入博客发布。',
                          ),
                        ),
                      )
                    else
                      SettingsGroup(
                        title: '文章列表',
                        trailing: catalog.loading
                            ? KbLoadingStatus(
                                '正在更新…',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  color: kb.fgMuted,
                                ),
                              )
                            : null,
                        children: <Widget>[
                          for (final item in catalog.posts)
                            _postRow(context, item),
                        ],
                      ),
                    Row(
                      children: <Widget>[
                        Text(
                          catalog.loading ? '正在读取文章…' : '共 ${catalog.total} 篇',
                          style: kb
                              .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                              .copyWith(
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                        ),
                        const Spacer(),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          enabled: catalog.hasPreviousPage,
                          onPressed: catalog.hasPreviousPage
                              ? catalog.previousPage
                              : null,
                          child: const Text('上一页'),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: Text(
                            '${catalog.page}',
                            style: kb
                                .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                                .copyWith(
                                  fontFeatures: const [
                                    FontFeature.tabularFigures(),
                                  ],
                                ),
                          ),
                        ),
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          enabled: catalog.hasNextPage,
                          onPressed: catalog.hasNextPage
                              ? catalog.nextPage
                              : null,
                          child: const Text('下一页'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _BlogPostRowTile extends StatefulWidget {
  const _BlogPostRowTile({super.key, required this.onTap, required this.child});

  final VoidCallback? onTap;
  final Widget child;

  @override
  State<_BlogPostRowTile> createState() => _BlogPostRowTileState();
}

class _BlogPostRowTileState extends State<_BlogPostRowTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;
    final bg = _hovered && interactive ? kb.hover : Colors.transparent;

    return MouseRegion(
      cursor: interactive ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: ColoredBox(color: bg, child: widget.child),
      ),
    );
  }
}
