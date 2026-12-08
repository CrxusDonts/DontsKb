// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_delegated_tasks.dart';
import 'agent_mobile_layout.dart';
import 'agent_proposal_flow.dart';
import 'agent_workspace.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_pane.dart';

class AgentScreenWorkspaceOverlay extends StatelessWidget {
  const AgentScreenWorkspaceOverlay({
    super.key,
    required this.api,
    required this.controller,
    required this.pane,
    required this.paneMaxWidth,
    required this.paneDocked,
    required this.paneWidth,
    required this.historyWidth,
    required this.fullScreen,
    required this.docked,
    required this.modal,
    required this.desktopInput,
    required this.scope,
    required this.taskId,
    required this.selection,
    required this.conversation,
    required this.proposalFlow,
    required this.workspaceConversation,
    required this.workspaceAccount,
    required this.allowArticleActions,
    required this.articleActionBusy,
    required this.matchesScope,
    required this.onReviewProposal,
    required this.onOpenDocument,
    required this.onCloseWorkspace,
    required this.onModifyOutput,
    required this.onLocateTask,
    required this.onPrefillDelegatedPrompt,
    required this.onWorkspaceLoaded,
    required this.onStageWorkspaceArticle,
  });

  final ApiClient api;
  final AgentController controller;
  final AgentWorkspacePane pane;
  final double paneMaxWidth;
  final bool paneDocked;
  final double paneWidth;
  final double historyWidth;
  final bool fullScreen;
  final bool docked;
  final bool modal;
  final bool desktopInput;
  final Object scope;
  final String? taskId;
  final AgentWorkspaceSelection? selection;
  final Widget conversation;
  final AgentProposalFlow proposalFlow;
  final String? workspaceConversation;
  final Object? workspaceAccount;
  final bool allowArticleActions;
  final bool articleActionBusy;
  final bool Function(String? conversation, Object? account) matchesScope;
  final Future<void> Function(Map<String, dynamic>) onReviewProposal;
  final void Function(String)? onOpenDocument;
  final void Function({bool restoreComposer}) onCloseWorkspace;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)
  onModifyOutput;
  final ValueChanged<String> onLocateTask;
  final void Function(String prompt, {bool closeModal})
  onPrefillDelegatedPrompt;
  final void Function(String taskId, Map<String, dynamic> detail)
  onWorkspaceLoaded;
  final Future<bool> Function(
    AgentWorkspaceArticleRequest request,
    String? conversation,
    Object? owner,
  )
  onStageWorkspaceArticle;

  bool get _isScopeCurrent =>
      matchesScope(workspaceConversation, workspaceAccount);

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compactMobileSheet = modal && agentIsCompactMobile(context);

    Widget buildWorkspaceBody() => Material(
      color: Colors.transparent,
      child: FocusScope(
        autofocus: modal,
        onKeyEvent: (_, event) {
          if (modal &&
              event is KeyDownEvent &&
              event.logicalKey == LogicalKeyboardKey.escape) {
            if (fullScreen) {
              pane.toggleFullScreen();
            } else {
              onCloseWorkspace(restoreComposer: true);
            }
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: AgentWorkspace(
          key: ValueKey(scope),
          api: api,
          controller: controller,
          initialTaskId: taskId!,
          fullScreen: fullScreen,
          onToggleFullScreen: !compactMobileSheet && (paneDocked || fullScreen)
              ? pane.toggleFullScreen
              : null,
          selection: selection,
          onSelectionChanged: (next) {
            if (_isScopeCurrent) pane.select(next);
          },
          onReviewProposal: onReviewProposal,
          isMaterialScopeCurrent: () => _isScopeCurrent,
          buildProposalReview: (proposal, close) => proposalFlow.buildReview(
            proposal,
            close,
            conversationId: workspaceConversation,
            account: workspaceAccount,
            embedded: true,
            closeForAdjustment: modal
                ? () => onCloseWorkspace(restoreComposer: true)
                : null,
          ),
          onOpenDocument: onOpenDocument,
          allowArticleActions: allowArticleActions,
          onClose: () =>
              onCloseWorkspace(restoreComposer: modal && desktopInput),
          onModifyOutput: (task, output) {
            if (!_isScopeCurrent) return;
            onModifyOutput(task, output);
            if (modal) onCloseWorkspace(restoreComposer: true);
          },
          onLocateTask: (id) {
            if (!_isScopeCurrent) return;
            onLocateTask(id);
            if (modal) onCloseWorkspace();
          },
          onDelegatedRedelegate: (child) {
            if (!_isScopeCurrent) return;
            onPrefillDelegatedPrompt(
              agentDelegatedRedelegatePrompt(child),
              closeModal: modal,
            );
          },
          onDelegatedAdjust: (child) {
            if (!_isScopeCurrent) return;
            onPrefillDelegatedPrompt(
              agentDelegatedAdjustPrompt(child),
              closeModal: modal,
            );
          },
          onDelegatedFollowUp: (child) {
            if (!_isScopeCurrent) return;
            onPrefillDelegatedPrompt(
              agentDelegatedFollowUpPrompt(child),
              closeModal: modal,
            );
          },
          onWorkspaceLoaded: (loadedTaskId, detail) {
            if (_isScopeCurrent) {
              onWorkspaceLoaded(loadedTaskId, detail);
            }
          },
          onArticleRequest: (request) async {
            final staged = await onStageWorkspaceArticle(
              request,
              workspaceConversation,
              workspaceAccount,
            );
            if (staged && modal && _isScopeCurrent) {
              onCloseWorkspace(restoreComposer: true);
            }
          },
          articleActionBusy: articleActionBusy,
        ),
      ),
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final duration = KbMotion.panelOf(context);
        final sheetHeight = constraints.maxHeight * 0.92;
        final dockedPaneWidth = paneWidth <= 180.0
            ? paneWidth
            : (paneWidth - kWorkspaceFloatingMargin).clamp(180.0, paneWidth);
        final desktopTargetRight = docked ? kWorkspaceFloatingMargin : 0.0;
        final desktopPanelWidth = docked ? dockedPaneWidth : paneWidth;
        return KbPanelTransition(
          open: taskId != null,
          child: conversation,
          builder: (context, reveal, conv) => Stack(
            children: <Widget>[
              AnimatedPositioned(
                duration: duration,
                curve: KbMotion.curve,
                left: 0,
                top: 0,
                bottom: 0,
                right: taskId != null && docked ? paneWidth + 1 : 0,
                child: conv!,
              ),
              if (modal)
                Positioned.fill(
                  left: compactMobileSheet || fullScreen ? 0 : historyWidth,
                  child: ModalBarrier(
                    color: kb.scrim.withValues(alpha: kb.scrim.a * reveal),
                    onDismiss: () =>
                        onCloseWorkspace(restoreComposer: desktopInput),
                    semanticsLabel: '关闭预览',
                  ),
                ),
              if (taskId != null && compactMobileSheet)
                Positioned(
                  key: const ValueKey('agent-workspace-pane'),
                  left: 0,
                  right: 0,
                  bottom: -sheetHeight * (1 - reveal),
                  height: sheetHeight,
                  child: KbGlassPanel.reading(
                    key: const ValueKey('agent-workspace-mobile-sheet'),
                    borderRadius: BorderRadius.vertical(
                      top: Radius.circular(kb.radiusHeroPanel),
                    ),
                    showShadow: true,
                    shadows: kb.shadowOverlay,
                    child: SafeArea(
                      top: false,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onVerticalDragEnd: (details) {
                              if ((details.primaryVelocity ?? 0) > 240) {
                                onCloseWorkspace(restoreComposer: false);
                              }
                            },
                            child: const KbSheetGrabber(),
                          ),
                          Expanded(child: buildWorkspaceBody()),
                        ],
                      ),
                    ),
                  ),
                )
              else if (taskId != null)
                Positioned(
                  key: const ValueKey('agent-workspace-pane'),
                  top: docked ? kWorkspaceFloatingMargin : 0,
                  bottom: docked ? kWorkspaceFloatingMargin : 0,
                  right:
                      desktopTargetRight - desktopPanelWidth * (1 - reveal),
                  width: desktopPanelWidth,
                  child: KbGlassPanel.reading(
                    borderRadius: fullScreen
                        ? BorderRadius.zero
                        : modal
                        ? BorderRadius.horizontal(
                            left: Radius.circular(kb.radiusHeroPanel),
                          )
                        : kb.borderRadiusPanel,
                    solid: fullScreen,
                    showShadow: !fullScreen,
                    shadows: modal ? kb.shadowOverlay : kb.shadowGlass,
                    child: buildWorkspaceBody(),
                  ),
                ),
              if (taskId != null && docked)
                Positioned(
                  right: paneWidth - 3,
                  top: 0,
                  bottom: 0,
                  width: 8,
                  child: AgentWorkspaceDivider(
                    pane: pane,
                    width: paneWidth,
                    maxWidth: paneMaxWidth,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

Future<AgentWorkspaceArticleRequest?> showAgentWorkspaceDialog(
  BuildContext context, {
  required ApiClient api,
  required AgentController controller,
  required String taskId,
  required AgentWorkspaceSelection initialSelection,
  required String conversationId,
  required Object? account,
  required AgentProposalFlow proposalFlow,
  required bool Function(String? conversation, Object? account) matchesScope,
  required Future<void> Function(Map<String, dynamic>) onReviewProposal,
  required void Function(String)? onOpenDocument,
  required bool allowArticleActions,
  required bool articleActionBusy,
  required void Function(Map<String, dynamic> task, Map<String, dynamic> output)
  onModifyOutput,
  required ValueChanged<String> onLocateTask,
  required ValueChanged<String> onPrefillDelegatedPrompt,
  required void Function(String taskId, Map<String, dynamic> detail)
  onWorkspaceLoaded,
}) {
  var selection = initialSelection;
  Widget buildDialogBody(
    BuildContext dialogContext,
    StateSetter setDialogState, {
    required bool asSheet,
  }) => AgentWorkspace(
    api: api,
    controller: controller,
    initialTaskId: taskId,
    selection: selection,
    onSelectionChanged: (next) => setDialogState(() => selection = next),
    onReviewProposal: onReviewProposal,
    isMaterialScopeCurrent: () => matchesScope(conversationId, account),
    buildProposalReview: (proposal, close) => proposalFlow.buildReview(
      proposal,
      close,
      conversationId: conversationId,
      account: account,
      embedded: true,
      closeForAdjustment: () => Navigator.pop(dialogContext),
    ),
    onOpenDocument: onOpenDocument,
    allowArticleActions: allowArticleActions,
    articleActionBusy: articleActionBusy,
    onClose: asSheet ? () => Navigator.pop(dialogContext) : null,
    onModifyOutput: (task, output) {
      if (matchesScope(conversationId, account)) {
        Navigator.pop(dialogContext);
        onModifyOutput(task, output);
      }
    },
    onLocateTask: (id) {
      if (matchesScope(conversationId, account)) {
        Navigator.pop(dialogContext);
        onLocateTask(id);
      }
    },
    onDelegatedRedelegate: (child) {
      if (matchesScope(conversationId, account)) {
        Navigator.pop(dialogContext);
        onPrefillDelegatedPrompt(agentDelegatedRedelegatePrompt(child));
      }
    },
    onDelegatedAdjust: (child) {
      if (matchesScope(conversationId, account)) {
        Navigator.pop(dialogContext);
        onPrefillDelegatedPrompt(agentDelegatedAdjustPrompt(child));
      }
    },
    onDelegatedFollowUp: (child) {
      if (matchesScope(conversationId, account)) {
        Navigator.pop(dialogContext);
        onPrefillDelegatedPrompt(agentDelegatedFollowUpPrompt(child));
      }
    },
    onWorkspaceLoaded: (loadedTaskId, detail) {
      if (matchesScope(conversationId, account)) {
        onWorkspaceLoaded(loadedTaskId, detail);
      }
    },
  );

  if (agentIsTouchMobile(context) && agentIsCompactMobile(context)) {
    return showKbBottomSheet<AgentWorkspaceArticleRequest>(
      context: context,
      builder: (sheetContext) => SizedBox(
        key: const ValueKey('agent-workspace-mobile-sheet'),
        height: MediaQuery.sizeOf(sheetContext).height * 0.92,
        child: SafeArea(
          top: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const KbSheetGrabber(),
              Expanded(
                child: StatefulBuilder(
                  builder: (ctx, setState) =>
                      buildDialogBody(ctx, setState, asSheet: true),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
  return showKbDialog<AgentWorkspaceArticleRequest>(
    context: context,
    builder: (_) => StatefulBuilder(
      builder: (ctx, setState) =>
          buildDialogBody(ctx, setState, asSheet: false),
    ),
  );
}
