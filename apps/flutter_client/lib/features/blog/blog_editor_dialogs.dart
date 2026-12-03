// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'blog_editor_fields.dart';

Widget wrapBlogShad(BuildContext context, Widget child) {
  if (ShadTheme.maybeOf(context) != null) return child;
  return ShadTheme(
    data: workspaceShadTheme(Theme.of(context).brightness),
    child: child,
  );
}

Future<Map<String, String>?> showBlogSiteLinkDialog(
  BuildContext context,
) async {
  final label = TextEditingController();
  final url = TextEditingController();
  final kb = context.kb;
  String? linkError;
  final result = await showDialog<Map<String, String>>(
    context: context,
    barrierColor: kb.scrim,
    builder: (dialogContext) => StatefulBuilder(
      builder: (dialogContext, setDialogState) => wrapBlogShad(
        dialogContext,
        ShadDialog(
          constraints: const BoxConstraints(maxWidth: 420),
          title: const Text('添加站点链接'),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('取消'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              onPressed: () {
                final trimmedLabel = label.text.trim();
                final uri = Uri.tryParse(url.text.trim());
                if (trimmedLabel.isEmpty || trimmedLabel.length > 50) {
                  setDialogState(() => linkError = '请输入 1–50 个字的链接名称。');
                  return;
                }
                if (uri == null ||
                    !{'http', 'https'}.contains(uri.scheme) ||
                    uri.host.isEmpty ||
                    uri.userInfo.isNotEmpty) {
                  setDialogState(() => linkError = '请输入有效的 HTTP/HTTPS 链接。');
                  return;
                }
                Navigator.pop(dialogContext, {
                  'label': trimmedLabel,
                  'url': uri.toString(),
                });
              },
              child: const Text('添加'),
            ),
          ],
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                BlogFieldLabel('名称'),
                ShadInput(
                  controller: label,
                  placeholder: const Text('例如 GitHub'),
                  onChanged: (_) {
                    if (linkError != null) {
                      setDialogState(() => linkError = null);
                    }
                  },
                ),
                const SizedBox(height: 12),
                BlogFieldLabel('HTTPS 链接'),
                ShadInput(
                  controller: url,
                  placeholder: const Text('https://example.com'),
                  onChanged: (_) {
                    if (linkError != null) {
                      setDialogState(() => linkError = null);
                    }
                  },
                ),
                if (linkError != null) ...<Widget>[
                  const SizedBox(height: 10),
                  Text(
                    linkError!,
                    style: dialogContext.kb.uiTextStyle(
                      fontSize: 12.5,
                      color: dialogContext.kb.danger,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    ),
  );
  label.dispose();
  url.dispose();
  return result;
}

Future<Map<String, String>?> showExistingBlogTagDialog(
  BuildContext context,
  Future<List<Map>> Function() load,
) {
  final kb = context.kb;
  return showDialog<Map<String, String>>(
    context: context,
    barrierColor: kb.scrim,
    builder: (dialogContext) => wrapBlogShad(
      dialogContext,
      ShadDialog(
        constraints: const BoxConstraints(maxWidth: 400, maxHeight: 460),
        title: const Text('选择已有标签'),
        actions: <Widget>[
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('取消'),
          ),
        ],
        child: Padding(
          padding: const EdgeInsets.only(top: 10),
          child: KbAsyncView<List<Map>>(
            load: load,
            loadingLabel: '正在加载标签…',
            errorLabel: '无法查询已有标签',
            builder: (context, available) => available.isEmpty
                ? const KbEmptyState(
                    icon: LucideIcons.tag,
                    title: '暂无已有标签',
                    padding: EdgeInsets.symmetric(vertical: 20),
                  )
                : ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 280),
                    child: SingleChildScrollView(
                      child: SettingsGroup(
                        margin: EdgeInsets.zero,
                        children: <Widget>[
                          for (final tag in available)
                            SettingsRow(
                              leading: Icon(
                                LucideIcons.hash,
                                size: 14,
                                color: kb.fgMuted,
                              ),
                              title: '#${tag['name']}',
                              description: '${tag['slug']}',
                              onTap: () => Navigator.pop(dialogContext, {
                                'name': tag['name'] as String,
                                'slug': tag['slug'] as String,
                              }),
                            ),
                        ],
                      ),
                    ),
                  ),
          ),
        ),
      ),
    ),
  );
}

Future<Map<String, String>?> showNewBlogTagDialog(
  BuildContext context,
  Future<Map<String, String>> Function(String name, String slug) resolve,
) {
  var name = '', slug = '', checking = false;
  String? error;
  return showKbDialog<Map<String, String>>(
    context: context,
    builder: (dialogContext) => StatefulBuilder(
      builder: (dialogContext, update) {
        Future<void> submit() async {
          if (checking) return;
          update(() {
            checking = true;
            error = null;
          });
          try {
            final tag = await resolve(name.trim(), slug.trim());
            if (dialogContext.mounted &&
                ModalRoute.of(dialogContext)?.isCurrent == true) {
              Navigator.pop(dialogContext, tag);
            }
          } catch (failure) {
            if (!dialogContext.mounted ||
                ModalRoute.of(dialogContext)?.isCurrent != true) {
              return;
            }
            update(() {
              checking = false;
              error = failure is FormatException
                  ? failure.message
                  : '无法查询已有标签，请重试：$failure';
            });
          }
        }

        return wrapBlogShad(
          dialogContext,
          ShadDialog(
            constraints: const BoxConstraints(maxWidth: 420),
            title: const Text('添加文章标签'),
            actions: <Widget>[
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('取消'),
              ),
              ShadButton(
                size: ShadButtonSize.sm,
                enabled: !checking,
                onPressed: checking ? null : submit,
                child: KbBusyLabel(
                  busy: checking,
                  label: '添加',
                  busyLabel: '正在核对标签',
                ),
              ),
            ],
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  BlogFieldLabel('标签名称'),
                  ShadInput(
                    enabled: !checking,
                    onChanged: (value) => name = value,
                    placeholder: const Text('例如 写作'),
                  ),
                  const SizedBox(height: 12),
                  BlogFieldLabel('新标签网址标识', helper: '小写字母、数字、连字符'),
                  ShadInput(
                    enabled: !checking,
                    onChanged: (value) => slug = value,
                    placeholder: const Text('例如 writing'),
                  ),
                  if (error case final message?)
                    Text(
                      message,
                      style: dialogContext.kb.uiTextStyle(
                        color: dialogContext.kb.danger,
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    ),
  );
}
