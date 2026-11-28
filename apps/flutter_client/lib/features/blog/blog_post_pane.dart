// ignore: deprecated_member_use
import 'package:flutter/material.dart' show Colors;
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

import 'blog_api.dart';
import 'blog_drafts.dart';
import 'blog_editor_fields.dart';
import 'blog_post_catalog.dart';

class BlogPostPane extends StatelessWidget {
  const BlogPostPane({
    super.key,
    required this.catalog,
    required this.post,
    required this.sourceId,
    required this.draft,
    required this.editable,
    required this.publicPath,
    required this.publicActions,
    required this.onOpenPublicPage,
    required this.onOpenDocument,
    required this.onOpenSelectedDocument,
    required this.onSelectSource,
    required this.onWithdraw,
    required this.onPreview,
    required this.onSave,
    required this.onDraftChanged,
    required this.onSelectTag,
    required this.onAddTag,
    required this.onPickImage,
  });

  final BlogPostCatalog catalog;
  final Map<String, dynamic>? post;
  final String? sourceId;
  final BlogPostDraft draft;
  final bool editable;
  final String? Function(Map?) publicPath;
  final Widget? publicActions;
  final void Function(String) onOpenPublicPage;
  final void Function(String)? onOpenDocument;
  final VoidCallback? onOpenSelectedDocument;
  final void Function(String) onSelectSource;
  final void Function(Map) onWithdraw;
  final VoidCallback onPreview;
  final VoidCallback onSave;
  final VoidCallback onDraftChanged;
  final VoidCallback onSelectTag;
  final VoidCallback onAddTag;
  final VoidCallback onPickImage;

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
    final isSelected = sourceDoc != null && sourceDoc == sourceId;

    return _BlogPostRowTile(
      key: ValueKey('blog-post-row-${item['id']}'),
      selected: isSelected,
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
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            color: kb.fgMuted,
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
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 28),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      '文章管理',
                      style: kb.serifTextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w600,
                        height: 1.3,
                        letterSpacing: -0.2,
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
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: kb.dangerTint,
                          borderRadius: kb.borderRadiusSurface,
                          border: Border.all(
                            color: kb.danger.withValues(alpha: 0.28),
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
                      Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        decoration: BoxDecoration(
                          color: kb.surface,
                          borderRadius: kb.borderRadiusGroup,
                          boxShadow: kb.shadowCard,
                        ),
                        child: const KbEmptyState(
                          icon: LucideIcons.fileText,
                          title: '没有符合当前条件的文章。',
                          description: '调整筛选条件，或从知识库页面中进入博客发布。',
                        ),
                      )
                    else
                      SettingsGroup(
                        title: '文章列表',
                        children: <Widget>[
                          for (final item in catalog.posts)
                            _postRow(context, item),
                        ],
                      ),
                    Row(
                      children: <Widget>[
                        Text(
                          catalog.loading ? '正在读取文章…' : '共 ${catalog.total} 篇',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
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
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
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
                    const SizedBox(height: 22),
                    if (sourceId != null)
                      ..._buildPostEditor(context)
                    else
                      Container(
                        decoration: BoxDecoration(
                          color: kb.surface,
                          borderRadius: kb.borderRadiusGroup,
                          boxShadow: kb.shadowCard,
                        ),
                        child: const KbEmptyState(
                          icon: LucideIcons.bookOpen,
                          title: '选择一篇文章，或从文档进入发布。',
                          description: '点击上方列表中的文章，即可编辑公开标题、摘要、标签与附件下载权限。',
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (sourceId != null)
          BlogStickyFooter(
            dirty: draft.dirty,
            unsavedLabel: '未保存文章修改',
            actions: <Widget>[
              if (onOpenSelectedDocument != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onOpenSelectedDocument,
                  leading: const Icon(LucideIcons.fileText, size: 13),
                  child: const Text('打开源文档'),
                ),
              if (post case final published?
                  when published['currentVersionId'] != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  enabled: editable,
                  foregroundColor: kb.danger,
                  hoverForegroundColor: kb.danger,
                  onPressed: editable ? () => onWithdraw(published) : null,
                  leading: const Icon(LucideIcons.undo2, size: 13),
                  child: const Text('撤回文章'),
                ),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: editable && post != null,
                onPressed: editable && post != null ? onPreview : null,
                leading: const Icon(LucideIcons.eye, size: 13),
                child: const Text('预览并发布'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: editable,
                onPressed: editable ? onSave : null,
                leading: const Icon(LucideIcons.save, size: 13),
                child: const Text('保存资料'),
              ),
            ],
          ),
      ],
    );
  }

  List<Widget> _buildPostEditor(BuildContext context) {
    final kb = context.kb;
    final orphanedIds = draft.orphanedDownloadIds.toList();

    return <Widget>[
      Row(
        children: <Widget>[
          Text(
            '发布资料',
            style: kb.serifTextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w600,
              color: kb.fg,
            ),
          ),
          const SizedBox(width: 8),
          if (draft.dirty)
            const KbStatusPill(
              label: '未保存',
              tone: KbStatusTone.warning,
              showDot: true,
            ),
          const Spacer(),
          ?publicActions,
        ],
      ),
      const SizedBox(height: 12),
      SettingsGroup(
        title: '文章信息',
        children: <Widget>[
          BlogEditorField(
            enabled: editable,
            onChanged: onDraftChanged,
            '标题',
            draft.title,
            placeholder: '公开文章标题',
            inputKey: const ValueKey('blog-post-title'),
          ),
          BlogEditorField(
            enabled: editable,
            onChanged: onDraftChanged,
            '网址标识',
            draft.slug,
            helper: post?['fixedSlug'] != null ? '已发布后网址标识不可更改' : '小写字母、数字和连字符',
            readOnly: post?['fixedSlug'] != null,
            inputKey: const ValueKey('blog-post-slug'),
          ),
          BlogEditorField(
            enabled: editable,
            onChanged: onDraftChanged,
            '摘要',
            draft.summary,
            placeholder: '显示在博客列表中的简短摘要',
            maxLines: 4,
          ),
          SettingsRow(
            title: '置顶',
            description: '在博客首页列表中优先展示此文章。',
            trailing: ShadSwitch(
              value: draft.pinned,
              enabled: editable,
              onChanged: !editable
                  ? null
                  : (v) {
                      draft.pinned = v;
                      onDraftChanged();
                    },
            ),
          ),
        ],
      ),
      SettingsGroup(
        title: '标签与封面',
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        '文章标签',
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      enabled: editable,
                      onPressed: editable ? onSelectTag : null,
                      child: const Text('选择已有'),
                    ),
                    const SizedBox(width: 4),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      enabled: editable,
                      onPressed: editable ? onAddTag : null,
                      leading: const Icon(LucideIcons.plus, size: 13),
                      child: const Text('添加标签'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (draft.tags.isEmpty)
                  Text(
                    '尚未添加标签。',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                  )
                else
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final tag in draft.tags)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: kb.subtle,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Text(
                                '#${tag['name']}',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                  color: kb.fg,
                                ),
                              ),
                              if (editable) ...<Widget>[
                                const SizedBox(width: 4),
                                GestureDetector(
                                  onTap: () {
                                    draft.tags.remove(tag);
                                    onDraftChanged();
                                  },
                                  child: MouseRegion(
                                    cursor: SystemMouseCursors.click,
                                    child: Icon(
                                      LucideIcons.x,
                                      size: 12,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                    ],
                  ),
              ],
            ),
          ),
          SettingsRow(
            leading: Icon(LucideIcons.image, size: 16, color: kb.fgMuted),
            title: '封面',
            description: draft.coverAssetId == null ? '未设置封面图。' : '已上传文章封面图。',
            trailing: Wrap(
              spacing: 6,
              children: <Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  enabled: editable,
                  onPressed: editable ? onPickImage : null,
                  leading: const Icon(LucideIcons.image, size: 13),
                  child: Text(draft.coverAssetId == null ? '上传封面' : '更换封面'),
                ),
                if (draft.coverAssetId != null)
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    enabled: editable,
                    foregroundColor: kb.danger,
                    hoverForegroundColor: kb.danger,
                    onPressed: editable
                        ? () {
                            draft.coverAssetId = null;
                            onDraftChanged();
                          }
                        : null,
                    child: const Text('移除封面'),
                  ),
              ],
            ),
          ),
        ],
      ),
      SettingsGroup(
        title: '附件下载权限',
        footer: '正文中的图片与图表会公开；只有勾选的附件允许公开下载。',
        children: <Widget>[
          if (draft.attachments.isEmpty && orphanedIds.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              child: Text(
                '正文中没有附件。',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
              ),
            ),
          for (final item in draft.attachments)
            SettingsRow(
              key: ValueKey('blog-attachment-${item['id']}'),
              leading: ShadCheckbox(
                value: draft.downloadAssetIds.contains(item['id']),
                enabled: editable,
                onChanged: !editable
                    ? null
                    : (v) {
                        if (v) {
                          draft.downloadAssetIds.add(item['id']!);
                        } else {
                          draft.downloadAssetIds.remove(item['id']);
                        }
                        onDraftChanged();
                      },
              ),
              title: item['filename']!,
              onTap: !editable
                  ? null
                  : () {
                      if (draft.downloadAssetIds.contains(item['id'])) {
                        draft.downloadAssetIds.remove(item['id']);
                      } else {
                        draft.downloadAssetIds.add(item['id']!);
                      }
                      onDraftChanged();
                    },
              trailing: KbStatusPill(
                label: draft.downloadAssetIds.contains(item['id'])
                    ? '允许公开下载'
                    : '私有',
                tone: draft.downloadAssetIds.contains(item['id'])
                    ? KbStatusTone.success
                    : KbStatusTone.neutral,
              ),
            ),
          for (final id in orphanedIds)
            SettingsRow(
              leading: Icon(
                LucideIcons.triangleAlert,
                size: 15,
                color: kb.warning,
              ),
              title: '历史授权附件已不在当前正文',
              description: id,
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                enabled: editable,
                onPressed: editable
                    ? () {
                        draft.downloadAssetIds.remove(id);
                        onDraftChanged();
                      }
                    : null,
                child: const Text('移除授权'),
              ),
            ),
        ],
      ),
    ];
  }
}

class _BlogPostRowTile extends StatefulWidget {
  const _BlogPostRowTile({
    super.key,
    required this.selected,
    required this.onTap,
    required this.child,
  });

  final bool selected;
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
    final bg = widget.selected
        ? kb.tint.withValues(alpha: 0.55)
        : _hovered && interactive
        ? kb.hover
        : Colors.transparent;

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
