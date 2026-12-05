import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_trace_waterfall.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_header.dart';
import 'agent_workspace_inspection.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_subagents.dart';

/// Builds a lightweight fallback [AgentWorkspaceData] from live task snapshot
/// fields when viewing subagents or trace before full workspace loading finishes.
AgentWorkspaceData? buildFallbackAgentWorkspaceData(
  Map<String, dynamic> latest,
  AgentWorkspaceTab tab,
) {
  if ((tab == AgentWorkspaceTab.subagents &&
          agentList(latest['delegatedTasks']).isNotEmpty) ||
      tab == AgentWorkspaceTab.trace) {
    return AgentWorkspaceData.fromJson(latest, <String, dynamic>{
      'taskId': latest['id'],
      'goalRevision': latest['goalRevision'],
      'sandbox': latest['sandbox'],
      'outputs': latest['workspaceOutputs'] ?? const [],
      'inputAssets': latest['inputAssets'] ?? const [],
      'files': const [],
      'commands': latest['sandboxCommands'] ?? const [],
    });
  }
  return null;
}

class AgentWorkspaceBody extends StatelessWidget {
  const AgentWorkspaceBody({
    super.key,
    required this.api,
    required this.controller,
    required this.tasks,
    required this.taskId,
    required this.selection,
    required this.view,
    required this.projection,
    required this.outputsProjection,
    required this.filesProjection,
    required this.mountedTabs,
    required this.outputAsset,
    required this.fileAsset,
    required this.browsingFiles,
    required this.fileTreeScope,
    required this.loading,
    required this.error,
    required this.fullScreen,
    required this.allowArticleActions,
    required this.articleActionBusy,
    required this.onSelectTask,
    required this.onSelectTab,
    required this.onSelectOutput,
    required this.onSelectDelegatedTask,
    required this.onSelectFile,
    required this.onBrowseFiles,
    required this.onLocateTask,
    required this.onReviewProposal,
    required this.onClearProposal,
    required this.onWriteArticle,
    required this.onModifyOutput,
    required this.onOpenMaterial,
    required this.onOpenSubagentMaterial,
    required this.onRefresh,
    required this.onClose,
    required this.onToggleFullScreen,
    required this.buildProposalReview,
    required this.onDelegatedRedelegate,
    required this.onDelegatedAdjust,
    required this.onDelegatedFollowUp,
  });

  final ApiClient api;
  final AgentController controller;
  final List<Map<String, dynamic>> tasks;
  final String taskId;
  final AgentWorkspaceSelection selection;
  final AgentWorkspaceData? view;
  final AgentWorkspaceView projection;
  final AgentWorkspaceView? outputsProjection;
  final AgentWorkspaceView? filesProjection;
  final Set<AgentWorkspaceTab> mountedTabs;
  final AgentWorkspaceAsset outputAsset;
  final AgentWorkspaceAsset fileAsset;
  final bool browsingFiles;
  final FocusScopeNode fileTreeScope;
  final bool loading;
  final String? error;
  final bool fullScreen;
  final bool allowArticleActions;
  final bool articleActionBusy;
  final ValueChanged<String> onSelectTask;
  final ValueChanged<AgentWorkspaceTab> onSelectTab;
  final ValueChanged<String?> onSelectOutput;
  final ValueChanged<String> onSelectDelegatedTask;
  final ValueChanged<String> onSelectFile;
  final VoidCallback onBrowseFiles;
  final VoidCallback? onLocateTask;
  final ValueChanged<Map<String, dynamic>> onReviewProposal;
  final VoidCallback onClearProposal;
  final void Function(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> task,
    AgentWorkspaceArticleSource source,
  )?
  onWriteArticle;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;
  final void Function(AgentWorkspaceData view, Map<String, dynamic> material)
  onOpenSubagentMaterial;
  final VoidCallback onRefresh;
  final VoidCallback? onClose;
  final VoidCallback? onToggleFullScreen;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;
  final ValueChanged<Map<String, dynamic>>? onDelegatedRedelegate;
  final ValueChanged<Map<String, dynamic>>? onDelegatedAdjust;
  final ValueChanged<Map<String, dynamic>>? onDelegatedFollowUp;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final resolvedTab = projection.resolvedTab;
    final activeAsset = resolvedTab == AgentWorkspaceTab.files
        ? fileAsset
        : outputAsset;

    final content = Material(
      color: onClose != null ? Colors.transparent : kb.readingSurfaceSolid,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          AgentWorkspaceHeader(
            tasks: tasks,
            fullScreen: fullScreen,
            onToggleFullScreen: onToggleFullScreen,
            taskId: taskId,
            view: view,
            projection: projection,
            browsingFiles:
                resolvedTab == AgentWorkspaceTab.files &&
                (browsingFiles || selection.filePath == null),
            asset: activeAsset,
            loading: loading,
            onSelectTask: onSelectTask,
            onSelectTab: onSelectTab,
            onSelectOutput: onSelectOutput,
            onSelectDelegatedTask: onSelectDelegatedTask,
            onLocateTask: onLocateTask,
            onReviewProposal: onReviewProposal,
            onWriteArticle: allowArticleActions ? onWriteArticle : null,
            onModifyOutput: allowArticleActions ? onModifyOutput : null,
            onRefresh: onRefresh,
            onClose: onClose ?? () => Navigator.pop(context),
            approvalMode: controller.approvalMode,
            articleActionBusy: articleActionBusy,
          ),
          Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          if (error != null)
            KbBanner(
              message: error!,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: loading ? null : onRefresh,
                child: const Text('重试'),
              ),
              rounded: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          Expanded(
            child: view == null
                ? Center(
                    child: loading
                        ? const Padding(
                            padding: EdgeInsets.all(24),
                            child: AgentLoadingPlaceholder(lines: 4),
                          )
                        : KbEmptyState(
                            icon: LucideIcons.circleAlert,
                            title: '无法读取当前内容',
                            action: ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: onRefresh,
                              child: const Text('重新读取'),
                            ),
                          ),
                  )
                : KbAnimatedIndexedStack(
                    index: resolvedTab.index,
                    unanimatedIndices: <int>{
                      AgentWorkspaceTab.outputs.index,
                      AgentWorkspaceTab.files.index,
                    },
                    children: <Widget>[
                      outputsProjection != null
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.outputs,
                              child: AgentWorkspaceOutputsCanvas(
                                taskId: taskId,
                                view: view!,
                                selection: selection,
                                outputAsset: outputAsset,
                                docProposals: outputsProjection!.docProposals,
                                selected: outputsProjection!.active.item,
                                review: outputsProjection!.active.proposal,
                                buildProposalReview: buildProposalReview,
                                onClose: onClose,
                                onClearProposal: onClearProposal,
                                onReviewProposal: onReviewProposal,
                              ),
                            )
                          : const SizedBox.shrink(),
                      filesProjection != null
                          ? ExcludeFocus(
                              excluding: resolvedTab != AgentWorkspaceTab.files,
                              child: AgentWorkspaceFiles(
                                key: ValueKey(view!.task['id'] ?? taskId),
                                view: view!,
                                browsingFiles: browsingFiles,
                                fileTreeScope: fileTreeScope,
                                onBrowseFiles: onBrowseFiles,
                                selected: filesProjection!.active.item,
                                selectedPath: filesProjection!.active.filePath,
                                requestedPath: selection.filePath,
                                iconForItem: agentWorkspaceAssetIcon,
                                buildAssetPreview: (_, item) =>
                                    AgentWorkspaceAssetPreview(
                                      asset: fileAsset,
                                      item: item,
                                    ),
                                onSelectFile: onSelectFile,
                                onOpenMaterial: onOpenMaterial,
                              ),
                            )
                          : const SizedBox.shrink(),
                      mountedTabs.contains(AgentWorkspaceTab.subagents)
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.subagents,
                              child: AgentWorkspaceSubagents(
                                controller: controller,
                                taskId: '${view!.task['id'] ?? taskId}',
                                delegatedTasks: view!.delegatedTasks,
                                selectedDelegatedTaskId:
                                    selection.delegatedTaskId,
                                active:
                                    resolvedTab == AgentWorkspaceTab.subagents,
                                onOpenMaterial: (material) =>
                                    onOpenSubagentMaterial(view!, material),
                                onRedelegate: onDelegatedRedelegate,
                                onAdjustAndRerun: onDelegatedAdjust,
                                onFollowUp: onDelegatedFollowUp,
                              ),
                            )
                          : const SizedBox.shrink(),
                      mountedTabs.contains(AgentWorkspaceTab.trace)
                          ? ExcludeFocus(
                              excluding: resolvedTab != AgentWorkspaceTab.trace,
                              child: AgentWorkspaceTrace(
                                api: api,
                                controller: controller,
                                task: view!.task,
                                active: resolvedTab == AgentWorkspaceTab.trace,
                                onOpenSubagent: onSelectDelegatedTask,
                                onOpenFile: onSelectFile,
                              ),
                            )
                          : const SizedBox.shrink(),
                      mountedTabs.contains(AgentWorkspaceTab.terminal)
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.terminal,
                              child: AgentWorkspaceTerminal(view: view!),
                            )
                          : const SizedBox.shrink(),
                    ],
                  ),
          ),
        ],
      ),
    );

    if (onClose != null) return content;
    final viewport = MediaQuery.sizeOf(context);
    return Dialog(
      backgroundColor: kb.readingSurfaceSolid,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusHeroPanel,
        side: BorderSide(color: kb.rimFlat, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: math.min(viewport.width - 24, 1000.0),
          maxHeight: math.min(viewport.height * 0.86, 680.0),
        ),
        child: content,
      ),
    );
  }
}

class AgentWorkspaceOutputsCanvas extends StatelessWidget {
  const AgentWorkspaceOutputsCanvas({
    super.key,
    required this.taskId,
    required this.view,
    required this.selection,
    required this.outputAsset,
    required this.docProposals,
    required this.selected,
    required this.review,
    required this.buildProposalReview,
    required this.onClose,
    required this.onClearProposal,
    required this.onReviewProposal,
  });

  final String taskId;
  final AgentWorkspaceData view;
  final AgentWorkspaceSelection selection;
  final AgentWorkspaceAsset outputAsset;
  final List<Map<String, dynamic>> docProposals;
  final Map<String, dynamic>? selected;
  final Map<String, dynamic>? review;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;
  final VoidCallback? onClose;
  final VoidCallback onClearProposal;
  final ValueChanged<Map<String, dynamic>> onReviewProposal;

  @override
  Widget build(BuildContext context) {
    if (review != null && buildProposalReview != null) {
      return KeyedSubtree(
        key: ValueKey((taskId, view.task['goalRevision'], review!['id'])),
        child: buildProposalReview!(review!, () {
          if (view.outputs.isEmpty) {
            (onClose ?? () => Navigator.of(context).pop())();
          } else {
            onClearProposal();
          }
        }),
      );
    }
    if (selected != null) {
      return AgentWorkspaceAssetPreview(asset: outputAsset, item: selected!);
    }
    if (selection.outputId != null && review == null) {
      return KbEmptyState(
        icon: LucideIcons.fileX,
        title: selection.outputVersion == null
            ? '此文件不可用'
            : '此文件的 v${selection.outputVersion!.version} 版本不可用',
      );
    }
    if (docProposals.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.all(14),
        children: <Widget>[
          SettingsGroup(
            children: <Widget>[
              for (final p in docProposals)
                SettingsRow(
                  leading: Icon(
                    LucideIcons.fileDiff,
                    size: 16,
                    color: context.kb.amber,
                  ),
                  title: '${p['summary'] ?? '提案'}',
                  description:
                      '变更审阅 · ${agentProposalStatusMeta(p['status']).label}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: context.kb.fgFaint,
                  ),
                  onTap: () => onReviewProposal(p),
                ),
            ],
          ),
        ],
      );
    }
    return const KbEmptyState(icon: LucideIcons.packageOpen, title: '暂无产物');
  }
}
