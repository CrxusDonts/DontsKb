// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'blog_editor_dialogs.dart';
import 'blog_preview_dialog.dart';
import 'blog_publication.dart';

/// Action buttons to visit or copy a published blog site or post URL.
class BlogPublicActions extends StatelessWidget {
  const BlogPublicActions({
    super.key,
    required this.isSite,
    required this.onOpen,
    required this.onCopy,
  });

  final bool isSite;
  final VoidCallback onOpen;
  final VoidCallback onCopy;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 6,
    children: <Widget>[
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: onOpen,
        leading: const Icon(LucideIcons.externalLink, size: 13),
        child: Text(isSite ? '访问博客' : '查看博客页面'),
      ),
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: onCopy,
        leading: const Icon(LucideIcons.copy, size: 13),
        child: Text(isSite ? '复制博客地址' : '复制文章链接'),
      ),
    ],
  );
}

Future<bool> showBlogLeaveDialog(
  BuildContext context, {
  required bool isPostEditor,
  required bool hasUncertain,
  required bool hasPending,
}) async {
  return await showKbDialog<bool>(
        context: context,
        builder: (dialogContext) => ensureKbShadTheme(
          dialogContext,
          child: ShadDialog.alert(
            title: Text(isPostEditor ? '离开文章发布？' : '离开博客管理？'),
            description: Text(
              hasUncertain ? '上次操作结果未知；离开后将失去本窗口的重试标识，请先重试核对。' : '当前表单尚未保存。',
            ),
            actions: <Widget>[
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext, false),
                child: const Text('返回'),
              ),
              ShadButton.destructive(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext, true),
                child: Text(hasPending ? '仍然离开' : '放弃修改'),
              ),
            ],
          ),
        ),
      ) ??
      false;
}

Future<bool> showBlogConfirmDialog(
  BuildContext context,
  String prompt, {
  bool destructive = false,
}) async {
  return await showKbDialog<bool>(
        context: context,
        builder: (dialogContext) => ensureKbShadTheme(
          dialogContext,
          child: ShadDialog.alert(
            title: const Text('确认操作'),
            description: Text(prompt),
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
                      child: const Text('确认'),
                    )
                  : ShadButton(
                      size: ShadButtonSize.sm,
                      onPressed: () => Navigator.pop(dialogContext, true),
                      child: const Text('确认'),
                    ),
            ],
          ),
        ),
      ) ??
      false;
}

Future<BlogPublicationPreview?> showBlogPublicationPreviewDialog(
  BuildContext context, {
  required bool isSite,
  required Future<BlogPublicationPreview> Function(BuildContext dialogContext)
  load,
}) {
  return showDialog<BlogPublicationPreview>(
    context: context,
    barrierColor: context.kb.scrim,
    builder: (dialogContext) => ensureKbShadTheme(
      dialogContext,
      child: KbAsyncView<BlogPublicationPreview>(
        loadingLabel: '正在准备发布预览…',
        errorLabel: '无法准备发布预览',
        load: () => load(dialogContext),
        pendingFrame: (context, body) => ShadDialog(
          title: Text(isSite ? '站点发布预览' : '文章发布预览'),
          actions: [
            ShadButton.outline(
              onPressed: () => Navigator.pop(context),
              child: const Text('取消'),
            ),
          ],
          child: body,
        ),
        builder: (context, result) => BlogPreviewDialog(
          preview: result.rendered,
          warnings: result.warnings,
          isSite: isSite,
          onConfirm: () => Navigator.pop(context, result),
        ),
      ),
    ),
  );
}

Future<void> showBlogPublicationResultDialog(
  BuildContext context, {
  required bool isSite,
  required bool isUpdate,
  required String? path,
  required Future<Uri>? url,
  required Widget Function(String path)? publicActionsBuilder,
}) async {
  final kb = context.kb;
  await showKbDialog<void>(
    context: context,
    builder: (dialogContext) => ensureKbShadTheme(
      dialogContext,
      child: ShadDialog(
        constraints: const BoxConstraints(maxWidth: 460),
        title: Row(
          children: <Widget>[
            Icon(LucideIcons.circleCheck, size: 18, color: kb.success),
            const SizedBox(width: 8),
            Text(
              isSite
                  ? '站点已发布'
                  : isUpdate
                  ? '文章公开版本已更新'
                  : '文章已公开发布',
            ),
          ],
        ),
        actions: <Widget>[
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('完成'),
          ),
        ],
        child: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: path == null
              ? const Text('公开页面已更新。')
              : FutureBuilder<Uri>(
                  future: url,
                  builder: (context, snapshot) => Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: kb.well.withValues(alpha: 0.55),
                          borderRadius: kb.borderRadiusRibbon,
                          border: Border.all(color: kb.hairline, width: 0.5),
                        ),
                        child: snapshot.hasData
                            ? SelectableText(
                                snapshot.data.toString(),
                                style: kb.monoTextStyle(
                                  fontSize: 12,
                                  color: kb.fg,
                                ),
                              )
                            : !snapshot.hasError
                            ? KbLoadingStatus(
                                '正在读取公开地址…',
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.fgMuted,
                                ),
                              )
                            : Text(
                                '暂时无法读取公开地址。',
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.fgMuted,
                                ),
                              ),
                      ),
                      if (publicActionsBuilder != null) ...<Widget>[
                        const SizedBox(height: 12),
                        publicActionsBuilder(path),
                      ],
                    ],
                  ),
                ),
        ),
      ),
    ),
  );
}
