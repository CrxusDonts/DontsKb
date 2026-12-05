// ignore: deprecated_member_use
import 'package:flutter/material.dart' show Tooltip;
import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';

import 'blog_drafts.dart';
import 'blog_editor_fields.dart';

class BlogSitePane extends StatelessWidget {
  const BlogSitePane({
    super.key,
    required this.site,
    required this.draft,
    required this.editable,
    required this.publicActions,
    required this.onDraftChanged,
    required this.onEditAbout,
    required this.onPickImage,
    required this.onAddLink,
    required this.onWithdraw,
    required this.onPreview,
    required this.onSave,
  });

  final Map<String, dynamic>? site;
  final BlogSiteDraft draft;
  final bool editable;
  final Widget? publicActions;
  final VoidCallback onDraftChanged;
  final VoidCallback onEditAbout;
  final VoidCallback onPickImage;
  final VoidCallback onAddLink;
  final VoidCallback onWithdraw;
  final VoidCallback onPreview;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final (siteStatusLabel, siteStatusTone) = site == null
        ? ('尚未创建站点', KbStatusTone.neutral)
        : site!['currentVersionId'] == null
        ? ('站点未发布', KbStatusTone.neutral)
        : ('站点已发布', KbStatusTone.success);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Expanded(
          child: SingleChildScrollView(
            padding: EdgeInsets.symmetric(
              horizontal: compact ? 16 : 36,
              vertical: compact ? 18 : 28,
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 640),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Text(
                      '站点资料',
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
                      '配置公开博客的名称、个人简介与关于页，确认预览后即可上线。',
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        height: 1.5,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(height: 20),
                    SettingsGroup(
                      title: '发布状态',
                      children: <Widget>[
                        SettingsRow(
                          title: '站点状态',
                          description: site == null
                              ? '先完善基本资料并保存草稿，再预览公开发布。'
                              : '沿“基本信息 → 关于 → 预览”流程更新公开站点。',
                          trailing: Wrap(
                            spacing: 6,
                            children: <Widget>[
                              KbStatusPill(
                                label: siteStatusLabel,
                                tone: siteStatusTone,
                              ),
                              if (draft.dirty)
                                const KbStatusPill(
                                  label: '未保存',
                                  tone: KbStatusTone.warning,
                                  showDot: true,
                                ),
                            ],
                          ),
                          expandedChild: publicActions,
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '基本信息',
                      children: <Widget>[
                        BlogEditorField(
                          '站点标识',
                          draft.siteKey,
                          helper: '小写字母、数字和连字符',
                          placeholder: '例如 my-notes',
                          enabled: editable,
                          onChanged: onDraftChanged,
                          inputKey: const ValueKey('blog-site-key'),
                        ),
                        BlogEditorField(
                          '站点名称',
                          draft.name,
                          placeholder: '公开博客名称',
                          enabled: editable,
                          onChanged: onDraftChanged,
                          inputKey: const ValueKey('blog-site-name'),
                        ),
                        BlogEditorField(
                          '一句话介绍',
                          draft.tagline,
                          placeholder: '简短的副标题或座右铭',
                          enabled: editable,
                          onChanged: onDraftChanged,
                        ),
                        BlogEditorField(
                          '身份',
                          draft.role,
                          placeholder: '例如 作者 / 研究者',
                          enabled: editable,
                          onChanged: onDraftChanged,
                        ),
                        BlogEditorField(
                          '简介',
                          draft.introduction,
                          placeholder: '展示在博客首页的个人或站点介绍',
                          maxLines: 4,
                          enabled: editable,
                          onChanged: onDraftChanged,
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '关于与形象',
                      children: <Widget>[
                        SettingsRow(
                          leading: Icon(
                            LucideIcons.filePenLine,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                          title: '关于页面（About）',
                          description: draft.about == null
                              ? '尚未编辑关于正文。'
                              : '已配置关于页面正文。',
                          trailing: ShadButton.outline(
                            size: ShadButtonSize.sm,
                            enabled: editable,
                            onPressed: editable ? onEditAbout : null,
                            leading: const Icon(
                              LucideIcons.filePenLine,
                              size: 13,
                            ),
                            child: const Text('编辑 About'),
                          ),
                        ),
                        SettingsRow(
                          leading: Icon(
                            LucideIcons.image,
                            size: 16,
                            color: kb.fgMuted,
                          ),
                          title: '站点头像',
                          description: draft.avatarAssetId == null
                              ? '支持 PNG / JPEG / WebP / GIF / AVIF，不超过 6 MiB。'
                              : '已上传头像资源。',
                          trailing: Wrap(
                            spacing: 6,
                            children: <Widget>[
                              ShadButton.outline(
                                size: ShadButtonSize.sm,
                                enabled: editable,
                                onPressed: editable ? onPickImage : null,
                                leading: const Icon(
                                  LucideIcons.image,
                                  size: 13,
                                ),
                                child: Text(
                                  draft.avatarAssetId == null ? '上传头像' : '更换头像',
                                ),
                              ),
                              if (draft.avatarAssetId != null)
                                ShadButton.ghost(
                                  size: ShadButtonSize.sm,
                                  enabled: editable,
                                  foregroundColor: kb.danger,
                                  hoverForegroundColor: kb.danger,
                                  onPressed: editable
                                      ? () {
                                          draft.avatarAssetId = null;
                                          onDraftChanged();
                                        }
                                      : null,
                                  child: const Text('移除头像'),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    SettingsGroup(
                      title: '站点链接',
                      trailing: ShadButton.ghost(
                        size: ShadButtonSize.sm,
                        enabled: editable,
                        onPressed: editable ? onAddLink : null,
                        leading: const Icon(LucideIcons.plus, size: 13),
                        child: const Text('添加链接'),
                      ),
                      children: <Widget>[
                        if (draft.links.isEmpty)
                          Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 14,
                            ),
                            child: Text(
                              '尚未添加站点链接。',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                color: kb.fgFaint,
                              ),
                            ),
                          )
                        else
                          for (var i = 0; i < draft.links.length; i++)
                            SettingsRow(
                              leading: Icon(
                                LucideIcons.link2,
                                size: 15,
                                color: kb.fgMuted,
                              ),
                              title: draft.links[i]['label']!,
                              description: draft.links[i]['url']!,
                              trailing: Tooltip(
                                message: '移除链接',
                                child: ShadButton.ghost(
                                  height: 26,
                                  width: 26,
                                  padding: EdgeInsets.zero,
                                  enabled: editable,
                                  onPressed: editable
                                      ? () {
                                          draft.links.removeAt(i);
                                          onDraftChanged();
                                        }
                                      : null,
                                  child: Icon(
                                    LucideIcons.x,
                                    size: 14,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        BlogStickyFooter(
          dirty: draft.dirty,
          unsavedLabel: '未保存站点修改',
          actions: <Widget>[
            if (site?['currentVersionId'] != null)
              ShadButton.ghost(
                size: ShadButtonSize.sm,
                enabled: editable,
                foregroundColor: kb.danger,
                hoverForegroundColor: kb.danger,
                onPressed: editable ? onWithdraw : null,
                leading: const Icon(LucideIcons.undo2, size: 13),
                child: const Text('撤回站点'),
              ),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: editable && site != null,
              onPressed: editable && site != null ? onPreview : null,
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
}
