// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import '../settings/trash_settings.dart';
import 'document_outline_panel.dart';
import 'document_session.dart';
import 'document_ui_helpers.dart';

Future<bool?> showRestoreVersionConfirmDialog(
  BuildContext context,
  int target,
) => showKbDialog<bool>(
  context: context,
  builder: (context) => DocumentDialogFrame(
    title: '恢复历史版本？',
    width: 420,
    body: Padding(
      padding: const EdgeInsets.all(20),
      child: Text(
        '修订 $target 将创建为新的当前修订。',
        style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.5),
      ),
    ),
    actions: [
      ShadButton.outline(
        onPressed: () => Navigator.pop(context, false),
        child: const Text('取消'),
      ),
      ShadButton(
        onPressed: () => Navigator.pop(context, true),
        child: const Text('恢复'),
      ),
    ],
  ),
);

Future<bool?> showTrashDocumentConfirmDialog(BuildContext context) =>
    showKbDialog<bool>(
      context: context,
      builder: (context) => DocumentDialogFrame(
        title: '移到回收站？',
        width: 420,
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            '此操作只回收当前文档，直接子页面将移到根目录。',
            style: context.kb.uiTextStyle(fontSize: 13.5, height: 1.55),
          ),
        ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('取消'),
          ),
          ShadButton.destructive(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('移到回收站'),
          ),
        ],
      ),
    );

Future<void> showWorkspaceTrashDialog(
  BuildContext context, {
  required ApiClient api,
  required VoidCallback onDocumentRestored,
}) => showKbDialog<void>(
  context: context,
  builder: (context) => DocumentDialogFrame(
    title: '回收站',
    width: 540,
    height: 460,
    body: SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: TrashSettings(
        api: api,
        onRestored: (captures) {
          if (!captures) onDocumentRestored();
        },
      ),
    ),
    actions: [
      ShadButton.outline(
        onPressed: () => Navigator.pop(context),
        child: const Text('关闭'),
      ),
    ],
  ),
);

class DocumentInlineAlert extends StatelessWidget {
  const DocumentInlineAlert({
    super.key,
    required this.message,
    required this.destructive,
    required this.actions,
  });

  final String message;
  final bool destructive;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    return KbBanner(
      message: message,
      tone: destructive ? KbStatusTone.danger : KbStatusTone.warning,
      trailing: actions.isEmpty
          ? null
          : Wrap(spacing: 6, runSpacing: 4, children: actions),
    );
  }
}

class DocumentLoadingSkeleton extends StatelessWidget {
  const DocumentLoadingSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(40, 48, 40, 48),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '正在载入文档标题与正文内容',
                  style: kb.uiTextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w600,
                    color: kb.ink,
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  '第一段正文内容正在加载中，请稍候片刻以便同步最新修订版本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第二段正文内容占位，保持温润纸感与安静阅读节奏。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
                const SizedBox(height: 12),
                Text(
                  '第三段简短占位文本。',
                  style: kb.uiTextStyle(fontSize: 15, height: 1.8),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class DocumentsScreenShell extends StatelessWidget {
  const DocumentsScreenShell({
    super.key,
    required this.documentId,
    required this.showAllDocuments,
    required this.session,
    required this.outlineOpen,
    required this.focusMode,
    required this.hideSidebar,
    required this.usesShellSidebar,
    required this.hasSidebarHeader,
    required this.body,
    required this.buildSidebar,
    required this.onDismissOutline,
    required this.onOpenOutlineBlock,
    required this.onToggleFocusMode,
    required this.onSaveShortcut,
  });

  final String? documentId;
  final bool showAllDocuments;
  final DocumentSession? session;
  final bool outlineOpen;
  final bool focusMode;
  final bool hideSidebar;
  final bool usesShellSidebar;
  final bool hasSidebarHeader;
  final Widget body;
  final Widget Function(BuildContext context, {required bool withHeaderFooter})
  buildSidebar;
  final VoidCallback onDismissOutline;
  final ValueChanged<String> onOpenOutlineBlock;
  final VoidCallback onToggleFocusMode;
  final VoidCallback onSaveShortcut;

  @override
  Widget build(BuildContext context) {
    final s = session;
    final mainContent = WorkspaceContextPanelHost(
      key: const ValueKey('document-main'),
      open: outlineOpen,
      panelScope: documentId,
      narrowBreakpoint: kCompactViewportBreakpoint,
      wideWidth: 280,
      narrowWidth: (MediaQuery.sizeOf(context).width * 0.82).clamp(
        240.0,
        296.0,
      ),
      content: KbViewTransition(
        destination: (documentId, showAllDocuments),
        enabled: s == null && (documentId == null || documentId!.isEmpty),
        child: body,
      ),
      onDismiss: onDismissOutline,
      panel: !outlineOpen || s == null
          ? null
          : DocumentOutlinePanel(
              content: Map<String, dynamic>.from(
                s.current.content['editor'] as Map,
              ),
              onOpen: onOpenOutlineBlock,
              onClose: onDismissOutline,
            ),
    );

    return ensureKbShadTheme(
      context,
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(
            LogicalKeyboardKey.keyF,
            meta: true,
            shift: true,
          ): onToggleFocusMode,
          const SingleActivator(LogicalKeyboardKey.keyS, meta: true):
              onSaveShortcut,
        },
        child: usesShellSidebar
            ? mainContent
            : hasSidebarHeader
            ? WorkspaceSidebarFrame(
                hidden: focusMode || hideSidebar,
                sidebar: buildSidebar(context, withHeaderFooter: true),
                content: mainContent,
              )
            : Row(
                children: [
                  if (!focusMode && !hideSidebar)
                    SizedBox(
                      width: 240,
                      child: buildSidebar(context, withHeaderFooter: false),
                    ),
                  Expanded(child: mainContent),
                ],
              ),
      ),
    );
  }
}
