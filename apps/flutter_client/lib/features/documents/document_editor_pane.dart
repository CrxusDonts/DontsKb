import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/api_client.dart';
import '../../data/document_draft_store.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import '../agent/agent_excerpt.dart';
import 'document_favorite.dart';
import 'document_session.dart';
import 'document_top_bar.dart';
import 'documents_screen_views.dart';

class DocumentDraftRecoveryBanner extends StatelessWidget {
  const DocumentDraftRecoveryBanner({
    super.key,
    required this.draft,
    required this.serverRevision,
    required this.onRestore,
    required this.onDiscard,
  });

  final DocumentDraft draft;
  final int serverRevision;
  final VoidCallback onRestore;
  final VoidCallback onDiscard;

  @override
  Widget build(BuildContext context) {
    final time = kbFormatTimeHm(draft.updatedAt.toLocal());
    final revisionDetail = draft.baseRevision == serverRevision
        ? '保存于 $time'
        : '基于修订 ${draft.baseRevision}，当前服务器为修订 $serverRevision，保存于 $time';
    return DocumentInlineAlert(
      message: '发现本机未确认草稿（$revisionDetail）。当前只读。恢复草稿可继续编辑，放弃草稿后可编辑服务器版本。',
      destructive: false,
      actions: [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: onDiscard,
          child: const Text('放弃草稿'),
        ),
        ShadButton(
          size: ShadButtonSize.sm,
          onPressed: onRestore,
          child: const Text('恢复草稿'),
        ),
      ],
    );
  }
}

class DocumentSaveAlertBanner extends StatelessWidget {
  const DocumentSaveAlertBanner({
    super.key,
    required this.session,
    required this.onResolveConflict,
  });

  final DocumentSession session;
  final VoidCallback onResolveConflict;

  @override
  Widget build(BuildContext context) {
    return DocumentInlineAlert(
      message: switch (session.status) {
        SaveStatus.conflict =>
          '服务器版本已改变。当前修改仍保留在窗口中。${session.serverVersion == null ? '' : ' 服务器标题：${session.serverVersion!.title}'}',
        SaveStatus.draftError when session.draftChangedElsewhere =>
          '本机草稿已在其他窗口更改。当前修改只保留在此窗口，尚未提交。请先复制当前内容，再重新打开文档核对草稿。',
        SaveStatus.draftError => '本机草稿写入失败，尚未提交到服务器。请先复制当前内容，再检查本机存储或重试。',
        _ => '当前修改仍保留。请检查连接后重试。',
      },
      destructive: session.status != SaveStatus.unknown,
      actions: [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: () => Clipboard.setData(
            ClipboardData(
              text: jsonEncode({
                'title': session.current.title,
                'content': session.current.content,
              }),
            ),
          ),
          child: const Text('复制当前内容'),
        ),
        if (session.status != SaveStatus.conflict)
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: () => session.save(),
            child: const Text('重试'),
          ),
        if (session.status == SaveStatus.conflict)
          ShadButton(
            size: ShadButtonSize.sm,
            onPressed: onResolveConflict,
            child: const Text('查看并解决冲突'),
          ),
      ],
    );
  }
}

class DocumentEditorPane extends StatelessWidget {
  const DocumentEditorPane({
    super.key,
    required this.api,
    required this.documentId,
    this.initialBlockId,
    required this.session,
    required this.editorController,
    required this.visibleAncestors,
    required this.focusMode,
    required this.showTrafficLightSpacer,
    required this.outlineOpen,
    required this.compact,
    required this.favorite,
    required this.moreMenuController,
    required this.canFindReplace,
    required this.onToggleFocusMode,
    required this.onToggleOutline,
    required this.onNavigate,
    required this.onResolveConflict,
    required this.onOpenAgent,
    required this.onHistory,
    required this.onExportPage,
    required this.onExportMarkdown,
    required this.onMove,
    required this.onCopyPageLink,
    required this.onOpenFindReplace,
    required this.onShowShortcuts,
    required this.onAttachments,
    required this.onBacklinks,
    this.onShareDocument,
    required this.onOpenBlog,
    required this.onTrashCurrent,
    required this.onComposingChanged,
    required this.onAvailabilityChanged,
    required this.onAskAgent,
    required this.onAskAgentDiagram,
    required this.onInternalLink,
    required this.onPeekInternalLink,
    required this.onCopyBlockLink,
    this.mobileSlimMode = false,
    this.onBack,
    this.foldableWide = false,
    this.treePaneOpen = true,
    this.onToggleTreePane,
  });

  final ApiClient api;
  final String documentId;
  final String? initialBlockId;
  final DocumentSession session;
  final EditorController editorController;
  final List<Map<String, dynamic>> visibleAncestors;
  final bool focusMode;
  final bool showTrafficLightSpacer;
  final bool outlineOpen;
  final bool compact;
  final DocumentFavorite favorite;
  final ShadPopoverController moreMenuController;
  final bool canFindReplace;
  final ValueChanged<bool> onToggleFocusMode;
  final VoidCallback onToggleOutline;
  final ValueChanged<String> onNavigate;
  final VoidCallback onResolveConflict;
  final VoidCallback onOpenAgent;
  final VoidCallback onHistory;
  final VoidCallback onExportPage;
  final VoidCallback onExportMarkdown;
  final VoidCallback onMove;
  final VoidCallback onCopyPageLink;
  final VoidCallback onOpenFindReplace;
  final VoidCallback onShowShortcuts;
  final VoidCallback onAttachments;
  final VoidCallback onBacklinks;
  final VoidCallback? onShareDocument;
  final VoidCallback? onOpenBlog;
  final VoidCallback onTrashCurrent;
  final ValueChanged<bool> onComposingChanged;
  final ValueChanged<bool> onAvailabilityChanged;
  final ValueChanged<AgentExcerpt>? onAskAgent;
  final ValueChanged<String>? onAskAgentDiagram;
  final void Function(String documentId, String? blockId) onInternalLink;
  final void Function(String documentId, [String? blockId]) onPeekInternalLink;
  final ValueChanged<String> onCopyBlockLink;
  final bool mobileSlimMode;
  final VoidCallback? onBack;
  final bool foldableWide;
  final bool treePaneOpen;
  final VoidCallback? onToggleTreePane;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        DocumentTopBar(
          session: session,
          visibleAncestors: visibleAncestors,
          focusMode: focusMode,
          showTrafficLightSpacer: showTrafficLightSpacer,
          outlineOpen: outlineOpen,
          favorite: favorite,
          moreMenuController: moreMenuController,
          canFindReplace: canFindReplace,
          onToggleFocusMode: onToggleFocusMode,
          onToggleOutline: onToggleOutline,
          onNavigate: onNavigate,
          onResolveConflict: onResolveConflict,
          onOpenAgent: onOpenAgent,
          onHistory: onHistory,
          onExportPage: onExportPage,
          onExportMarkdown: onExportMarkdown,
          onMove: onMove,
          onCopyPageLink: onCopyPageLink,
          onOpenFindReplace: onOpenFindReplace,
          onShowShortcuts: onShowShortcuts,
          onAttachments: onAttachments,
          onBacklinks: onBacklinks,
          onShareDocument: onShareDocument,
          onOpenBlog: onOpenBlog,
          onTrashCurrent: onTrashCurrent,
          mobileSlimMode: mobileSlimMode,
          onBack: onBack,
          foldableWide: foldableWide,
          treePaneOpen: treePaneOpen,
          onToggleTreePane: onToggleTreePane,
        ),
        if (session.hasFutureLocalDraft)
          const DocumentInlineAlert(
            message: '检测到更新版本客户端保存的本机草稿，已原样保留。请使用新版客户端继续处理。',
            destructive: false,
            actions: [],
          ),
        if (session.pendingLocalDraft case final draft?)
          DocumentDraftRecoveryBanner(
            draft: draft,
            serverRevision: session.revision,
            onRestore: session.restorePendingLocalDraft,
            onDiscard: () => unawaited(session.discardPendingLocalDraft()),
          ),
        if (session.status == SaveStatus.conflict ||
            session.status == SaveStatus.unknown ||
            session.status == SaveStatus.draftError ||
            session.status == SaveStatus.error)
          DocumentSaveAlertBanner(
            session: session,
            onResolveConflict: onResolveConflict,
          ),
        Expanded(
          child: Padding(
            padding: mobileSlimMode
                ? EdgeInsets.fromLTRB(
                    6,
                    2,
                    6,
                    6 + MediaQuery.paddingOf(context).bottom,
                  )
                : foldableWide
                ? const EdgeInsets.fromLTRB(4, 2, 10, 10)
                : compact
                ? const EdgeInsets.fromLTRB(8, 2, 8, 8)
                : EdgeInsets.fromLTRB(
                    focusMode ? 16 : 4,
                    2,
                    outlineOpen ? 0 : (focusMode ? 16 : 12),
                    12,
                  ),
            // Approach A static non-blurred reading sheet (zero BackdropFilter
            // or opacity/scale/clip animations over EditorView).
            child: KbReadingSheet(
              solid: true,
              radius: compact
                  ? context.kb.radiusTile
                  : context.kb.radiusHeroPanel,
              child: EditorView(
                key: ValueKey((session, session.editorReloadVersion)),
                documentId: documentId,
                title: session.current.title,
                showTitle: true,
                readOnly: session.hasPendingLocalDraft,
                controller: editorController,
                initialBlockId: initialBlockId,
                content: Map<String, dynamic>.from(
                  session.current.content['editor'] as Map,
                ),
                onTitleChanged: (value) => session.change(title: value),
                onChanged: (value) => session.change(editor: value),
                onComposingChanged: onComposingChanged,
                onOpenedBaseline: (baseline) => session.syncEditorBaseline(
                  title: baseline.title,
                  editor: baseline.content,
                ),
                onAvailabilityChanged: onAvailabilityChanged,
                onSave: session.save,
                onAskAgent: onAskAgent,
                onAskAgentDiagram: onAskAgentDiagram,
                onInternalLink: onInternalLink,
                onPeekInternalLink: onPeekInternalLink,
                referencePreviewApi: api,
                onCopyBlockLink: onCopyBlockLink,
                onOpenLink: (uri) =>
                    launchUrl(uri, mode: LaunchMode.externalApplication),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
