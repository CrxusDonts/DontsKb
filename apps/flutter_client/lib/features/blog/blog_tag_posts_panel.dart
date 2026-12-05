// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

/// Confirmation alert shown before applying a batch tag change to posts.
Future<bool?> confirmBlogTagBatchDialog(
  BuildContext context, {
  required int postCount,
  required bool destructive,
}) {
  final kb = context.kb;
  return showDialog<bool>(
    context: context,
    barrierColor: kb.scrim,
    builder: (dialogContext) => ensureKbShadTheme(
      dialogContext,
      child: ShadDialog.alert(
        title: const Text('确认修改标签？'),
        description: Text('将修改本批 $postCount 篇文章的发布草稿，已公开版本需重新发布后才会改变。'),
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('取消'),
          ),
          destructive
              ? ShadButton.destructive(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: const Text('确认修改'),
                )
              : ShadButton(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: const Text('确认修改'),
                ),
        ],
      ),
    ),
  );
}

/// Associated posts drawer/panel for inspecting, renaming, merging, or removing a tag.
class BlogTagPostsPanel extends StatelessWidget {
  const BlogTagPostsPanel({
    super.key,
    required this.selectedName,
    required this.action,
    required this.renameController,
    required this.mergeSelectController,
    required this.mergeSlug,
    required this.mergeCandidates,
    required this.posts,
    required this.postPage,
    required this.postTotal,
    required this.busy,
    required this.readingPosts,
    required this.canSubmit,
    required this.onClose,
    required this.onMergeSlugChanged,
    required this.onPreviousBatch,
    required this.onNextBatch,
    required this.onSubmit,
  });

  final String? selectedName;
  final String? action;
  final TextEditingController renameController;
  final ShadSelectController<String> mergeSelectController;
  final String? mergeSlug;
  final List<Map> mergeCandidates;
  final List<dynamic> posts;
  final int postPage;
  final int? postTotal;
  final bool busy;
  final bool readingPosts;
  final bool canSubmit;
  final VoidCallback onClose;
  final ValueChanged<String?> onMergeSlugChanged;
  final VoidCallback onPreviousBatch;
  final VoidCallback onNextBatch;
  final VoidCallback onSubmit;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return SettingsGroup(
      title: '#$selectedName · 关联文章',
      trailing: Tooltip(
        message: '关闭关联文章',
        child: ShadButton.ghost(
          height: 24,
          width: 24,
          padding: EdgeInsets.zero,
          enabled: !busy || readingPosts,
          onPressed: busy && !readingPosts ? null : onClose,
          child: Icon(LucideIcons.x, size: 14, color: kb.fgMuted),
        ),
      ),
      children: <Widget>[
        if (action == 'rename')
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  '新名称（网址标识保持不变）',
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
                const SizedBox(height: 6),
                ShadInput(
                  controller: renameController,
                  maxLength: 50,
                  placeholder: const Text('输入新标签名称'),
                ),
              ],
            ),
          ),
        if (action == 'merge')
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  '目标标签（当前目录页）',
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
                  ),
                ),
                const SizedBox(height: 6),
                ShadSelect<String>(
                  controller: mergeSelectController,
                  initialValue: mergeSlug,
                  placeholder: const Text('选择目标标签'),
                  onChanged: onMergeSlugChanged,
                  selectedOptionBuilder: (context, value) {
                    final matched = mergeCandidates.where(
                      (tag) => tag['slug'] == value,
                    );
                    final label = matched.isNotEmpty
                        ? '${matched.first['name']}'
                        : value;
                    return Text(label);
                  },
                  options: <Widget>[
                    for (final tag in mergeCandidates)
                      ShadOption<String>(
                        value: tag['slug'] as String,
                        child: Text('${tag['name']}'),
                      ),
                  ],
                ),
              ],
            ),
          ),
        if (action == 'remove')
          Padding(
            padding: const EdgeInsets.all(14),
            child: Text(
              '将从当前批次文章中移除此标签。',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.warning),
            ),
          ),
        if (readingPosts && posts.isEmpty)
          const KbDetailLoading(label: '正在加载关联文章…')
        else if (posts.isEmpty && postTotal != null && !busy)
          const Padding(padding: EdgeInsets.all(14), child: Text('当前批次没有关联文章。'))
        else
          for (final item in posts)
            SettingsRow(
              leading: Icon(LucideIcons.fileText, size: 14, color: kb.fgMuted),
              title: '${item['metadata']['title']}',
              trailing: KbStatusPill(
                label: '修订 ${item['revision']}',
                tone: KbStatusTone.neutral,
              ),
            ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              if (readingPosts)
                KbLoadingStatus(
                  '正在加载关联文章…',
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                )
              else if (postTotal != null)
                Text(
                  '共 $postTotal 篇',
                  style: kb
                      .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                      .copyWith(
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                ),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    enabled: !busy && postPage > 1,
                    onPressed: busy || postPage <= 1 ? null : onPreviousBatch,
                    child: const Text('上一批'),
                  ),
                  Text(
                    '$postPage',
                    style: kb
                        .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                        .copyWith(
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                  ),
                  ShadButton.outline(
                    size: ShadButtonSize.sm,
                    enabled: !busy && postPage * 100 < (postTotal ?? 0),
                    onPressed: busy || postPage * 100 >= (postTotal ?? 0)
                        ? null
                        : onNextBatch,
                    child: const Text('下一批'),
                  ),
                  if (action != 'inspect')
                    action == 'remove'
                        ? ShadButton.destructive(
                            size: ShadButtonSize.sm,
                            enabled: canSubmit,
                            onPressed: canSubmit ? onSubmit : null,
                            child: const Text('移除此批标签'),
                          )
                        : ShadButton(
                            size: ShadButtonSize.sm,
                            enabled: canSubmit,
                            onPressed: canSubmit ? onSubmit : null,
                            child: Text(
                              action == 'merge' ? '合并此批标签' : '重命名此批标签',
                            ),
                          ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}
