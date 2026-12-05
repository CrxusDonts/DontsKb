import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../app/responsive_layout.dart';
import '../data/asset_service.dart';
import '../data/session.dart';
import '../ui/core/ui_core.dart';
import 'file_saver.dart';
import 'html_runtime_preview.dart';

Future<void> showEditorHtmlPreview({
  required BuildContext context,
  required AssetService assets,
  required String assetId,
  required SessionController? authentication,
  required bool Function() isCurrent,
  required Object? title,
  required Object? height,
  required bool externalResources,
  required bool sourceOnly,
}) async {
  final owner = authentication?.account;
  bool authenticated() =>
      authentication == null ||
      (owner != null &&
          identical(authentication.account, owner) &&
          !authentication.reauthenticationRequired);
  if (!authenticated()) return;
  try {
    final result = await assets.readWithLimit(assetId, 5 * 1024 * 1024);
    final html = utf8.decode(result);
    if (!context.mounted || !isCurrent() || !authenticated()) return;
    await showKbDialog<void>(
      context: context,
      containsPlatformView: true,
      builder: (context) {
        final kb = context.kb;
        final viewport = MediaQuery.sizeOf(context);
        final targetHeight = height is int
            ? height.clamp(280, 960).toDouble() + 56
            : 620.0;
        final compact = isCompactViewport(context);
        final dialog = Dialog(
          insetPadding: compact
              ? const EdgeInsets.all(12)
              : const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
          backgroundColor: kb.surface,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.line),
          ),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(math.max(0.0, viewport.width - 24), 850.0),
              maxHeight: math.min(
                math.max(0.0, viewport.height * 0.86),
                targetHeight,
              ),
            ),
            child: Column(
              children: [
                Container(
                  height: 46,
                  color: kb.surface,
                  padding: const EdgeInsets.fromLTRB(16, 0, 8, 0),
                  child: Row(
                    children: [
                      Icon(LucideIcons.code, size: 15, color: kb.fgMuted),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          title is String && title.isNotEmpty
                              ? title
                              : sourceOnly
                              ? 'HTML 源码'
                              : 'HTML 预览',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      if (sourceOnly)
                        ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: () {
                            Clipboard.setData(ClipboardData(text: html));
                            showKbToast(context, '已复制源码');
                          },
                          child: const Text('复制源码'),
                        ),
                      const SizedBox(width: 4),
                      IconButton(
                        onPressed: () => Navigator.pop(context),
                        tooltip: '关闭',
                        icon: Icon(LucideIcons.x, size: 16, color: kb.fgMuted),
                      ),
                    ],
                  ),
                ),
                Divider(height: 1, color: kb.line),
                Expanded(
                  child: sourceOnly
                      ? SingleChildScrollView(
                          padding: const EdgeInsets.all(18),
                          child: SelectableText(
                            html,
                            style: kb.monoTextStyle(fontSize: 12, color: kb.fg),
                          ),
                        )
                      : HtmlRuntimePreview(
                          html: html,
                          externalResources: externalResources,
                          excludedOrigins: [assets.api.origin],
                        ),
                ),
              ],
            ),
          ),
        );
        if (authentication == null) return dialog;
        return ListenableBuilder(
          listenable: authentication,
          child: dialog,
          builder: (context, child) => authenticated()
              ? child!
              : AlertDialog(
                  title: const Text('登录已结束'),
                  actions: [
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: () => Navigator.pop(context),
                      child: const Text('关闭'),
                    ),
                  ],
                ),
        );
      },
    );
  } on Exception {
    if (context.mounted) {
      showKbToast(context, '无法载入 HTML 预览。', tone: KbStatusTone.danger);
    }
  }
}

Future<void> downloadEditorAttachment(
  BuildContext context,
  AssetService assets,
  String id,
  String name,
) async {
  try {
    final suggestedName = name.split(RegExp(r'[/\\]')).last;
    if (Platform.isAndroid) {
      final bytes = await assets.read(id);
      if (!context.mounted) return;
      await saveUserFile(suggestedName: suggestedName, bytes: bytes);
      return;
    }
    final location = await getSaveLocation(suggestedName: suggestedName);
    if (location == null || !context.mounted) return;
    final bytes = await assets.read(id);
    await XFile.fromData(bytes, name: name).saveTo(location.path);
  } on Exception {
    if (context.mounted) {
      showKbToast(context, '下载附件失败。', tone: KbStatusTone.danger);
    }
  }
}
