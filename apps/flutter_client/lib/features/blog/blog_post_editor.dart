import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'blog_drafts.dart';
import 'blog_editor_fields.dart';

class BlogPostEditor extends StatelessWidget {
  const BlogPostEditor({
    super.key,
    required this.post,
    required this.draft,
    required this.editable,
    required this.suggesting,
    required this.suggestionNotice,
    required this.publicActions,
    required this.onSuggest,
    required this.onOpenDocument,
    required this.onWithdraw,
    required this.onPreview,
    required this.onSave,
    required this.onDraftChanged,
    required this.onSelectTag,
    required this.onAddTag,
    required this.onPickImage,
  });

  final Map<String, dynamic>? post;
  final BlogPostDraft draft;
  final bool editable, suggesting;
  final String? suggestionNotice;
  final Widget? publicActions;
  final VoidCallback? onSuggest, onOpenDocument;
  final void Function(Map) onWithdraw;
  final VoidCallback onPreview,
      onSave,
      onDraftChanged,
      onSelectTag,
      onAddTag,
      onPickImage;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final needsSave = post == null || draft.dirty;
    return Column(
      children: [
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 760),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: _buildPostEditor(context),
                ),
              ),
            ),
          ),
        ),
        BlogStickyFooter(
          dirty: draft.dirty,
          unsavedLabel: '未保存文章修改',
          actions: [
            if (post case final published?
                when published['currentVersionId'] != null)
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: editable,
                foregroundColor: kb.danger,
                hoverForegroundColor: kb.danger,
                onPressed: editable ? () => onWithdraw(published) : null,
                child: const Text('撤回文章'),
              ),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: editable,
              onPressed: editable ? onSave : null,
              child: const Text('保存资料'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              enabled: editable,
              onPressed: editable ? onPreview : null,
              leading: const Icon(LucideIcons.eye, size: 13),
              child: Text(needsSave ? '保存并预览' : '预览并发布'),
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
      Wrap(
        spacing: 10,
        runSpacing: 6,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          Text(
            '发布资料',
            style: kb.serifTextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w600,
              color: kb.fg,
            ),
          ),
          if (draft.dirty)
            const KbStatusPill(
              label: '未保存',
              tone: KbStatusTone.warning,
              showDot: true,
            ),
          ShadButton.outline(
            size: ShadButtonSize.sm,
            enabled: editable && onSuggest != null,
            onPressed: editable ? onSuggest : null,
            leading: const Icon(LucideIcons.sparkles, size: 13),
            child: Text(suggesting ? 'AI 正在整理…' : 'AI 整理'),
          ),
          if (onOpenDocument != null)
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: onOpenDocument,
              child: const Text('打开源文档'),
            ),
          ?publicActions,
        ],
      ),
      if (suggestionNotice case final notice? when notice.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(
            notice,
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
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
