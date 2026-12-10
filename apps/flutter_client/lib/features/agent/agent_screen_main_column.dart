// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_conversation_header.dart';
import 'agent_home.dart';
import 'agent_location.dart';
import 'agent_mobile_layout.dart';
import 'agent_overview_rail.dart';
import 'agent_overview_summary.dart';
import 'agent_protocol.dart';
import 'agent_schedule_library.dart';
import 'agent_thread_view.dart';
import 'agent_transcript.dart';
import 'agent_ui_kit.dart';
import 'agent_waiting_queue.dart';
import 'agent_workspace.dart';

AgentSnapshot? buildAgentStreamSnapshot(
  AgentSnapshot? snapshot,
  String? focusTask,
) {
  final selectedTask = snapshot?.tasks
      .where((task) => task['id'] == focusTask && !isAgentTaskSuperseded(task))
      .firstOrNull;
  if (snapshot == null || selectedTask == null) return snapshot;
  return AgentSnapshot(
    snapshot.conversation,
    [selectedTask],
    snapshot.sequence,
    messages: snapshot.messages
        .where(
          (message) =>
              message['id'] == selectedTask['triggerMessageId'] ||
              message['linkedTaskId'] == focusTask,
        )
        .toList(),
    visibleRefs: snapshot.visibleRefs,
    contextUsage: snapshot.contextUsage,
    memoryUpdates: snapshot.memoryUpdates
        .where((update) => update.taskId == focusTask)
        .toList(),
  );
}

int computeAgentSidebarFingerprint({
  required List<Map<String, dynamic>> conversations,
  required bool loadingConversations,
  required String? selectedId,
  required AgentView view,
  required String searchText,
  required Set<String> expandedGroups,
  required Set<String> collapsedSearchGroups,
}) => Object.hash(
  conversations.length,
  Object.hashAll([
    for (final c in conversations)
      Object.hash(
        c['id'],
        c['title'],
        c['updatedAt'],
        Object.hashAll([
          for (final a in agentList(c['attention']))
            Object.hash(
              a['kind'],
              a['taskId'],
              a['proposalId'],
              a['status'],
              a['title'],
            ),
        ]),
      ),
  ]),
  loadingConversations,
  selectedId,
  view,
  searchText,
  Object.hashAllUnordered(expandedGroups),
  Object.hashAllUnordered(collapsedSearchGroups),
);

class AgentScreenSidebarFrame extends StatelessWidget {
  const AgentScreenSidebarFrame({
    super.key,
    required this.usesShellSidebar,
    required this.unifiedSidebar,
    required this.sidebarVisible,
    required this.narrow,
    required this.standalone,
    required this.preferences,
    required this.sidebar,
    required this.content,
    this.foldableWide = false,
  });

  final bool usesShellSidebar;
  final bool unifiedSidebar;
  final bool sidebarVisible;
  final bool narrow;
  final bool standalone;
  final bool foldableWide;
  final dynamic preferences;
  final Widget sidebar;
  final Widget content;

  @override
  Widget build(BuildContext context) {
    if (usesShellSidebar) return content;
    if (unifiedSidebar) {
      return WorkspaceSidebarFrame(
        hidden: !sidebarVisible,
        sidebar: sidebar,
        preferences: preferences,
        content: content,
      );
    }
    final width = foldableWide
        ? kAgentFoldableSidebarWidth
        : (narrow ? 196.0 : 220.0);
    return ColoredBox(
      color: Colors.transparent,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (sidebarVisible)
            WorkspaceFloatingSidebarShell(
              key: foldableWide
                  ? const ValueKey('agent-foldable-session-pane')
                  : null,
              width: width,
              applyMacTopClearance: !foldableWide && standalone,
              child: sidebar,
            ),
          Expanded(child: content),
        ],
      ),
    );
  }
}

class AgentScreenMainColumn extends StatelessWidget {
  const AgentScreenMainColumn({
    super.key,
    required this.api,
    required this.vm,
    required this.location,
    required this.constraints,
    required this.compact,
    required this.usesShellSidebar,
    required this.outerCollapsed,
    required this.hideSidebar,
    required this.sidebarVisible,
    required this.unifiedSidebar,
    required this.heroEmpty,
    required this.workspaceOpen,
    this.overviewSummary,
    this.overviewDockedMode = false,
    this.overviewDockedOpen = false,
    this.onToggleOverviewRail,
    this.mainColumnMaxWidth = kAgentMainColumnSplitMaxWidth,
    this.waitingQueueMaxWidth = kAgentWaitingQueueSplitMaxWidth,
    required this.cachedWorkspaces,
    required this.selection,
    required this.streamSnapshot,
    required this.selectedTask,
    required this.focusTask,
    required this.queue,
    required this.queueScroll,
    required this.streamController,
    required this.composerKey,
    required this.showComposer,
    required this.home,
    required this.desktopHomeComposer,
    required this.switching,
    this.loadingConversationId,
    required this.forking,
    required this.hasPendingSubmission,
    required this.canChooseSendMode,
    required this.canExpandToFullPage,
    required this.hasCloseButton,
    required this.onNavigate,
    required this.onOpenHistory,
    required this.onToggleSidebar,
    required this.onOpenReview,
    required this.onLocatePendingOther,
    required this.onOpenOutputsOrFiles,
    required this.onOpenTerminal,
    required this.onOpenTrace,
    required this.onOpenSubagent,
    required this.onOpenSkills,
    required this.onOpenConnections,
    required this.onOpenSchedules,
    required this.onCloseWorkspace,
    required this.onSelectConversation,
    required this.onRenameConversation,
    required this.onCompactConversation,
    required this.onCreateConversation,
    required this.onSettings,
    this.onOpenMemorySettings,
    required this.onExpand,
    required this.onClose,
    this.onLocateAttention,
    this.mobileTopBar,
    required this.onFillPrompt,
    required this.onFork,
    required this.onScheduledTask,
    required this.onOpenWorkRef,
    this.onOpenWorkspaceOutput,
    required this.onOpenSentReference,
    required this.onShowMaterial,
    required this.onEditQueuedGoal,
    this.onRetryLocalMessage,
    this.onEditLocalMessage,
    this.onDiscardLocalMessage,
    this.editingTaskId,
    this.onEditLatestTask,
    required this.buildDraftStart,
    required this.buildComposer,
    required this.buildRun,
  });

  final ApiClient api;
  final AgentController vm;
  final AgentLocation location;
  final BoxConstraints constraints;
  final bool compact;
  final bool usesShellSidebar;
  final bool outerCollapsed;
  final bool hideSidebar;
  final bool sidebarVisible;
  final bool unifiedSidebar;
  final bool heroEmpty;
  final bool workspaceOpen;
  final AgentOverviewSummary? overviewSummary;
  final bool overviewDockedMode;
  final bool overviewDockedOpen;
  final VoidCallback? onToggleOverviewRail;
  final double mainColumnMaxWidth;
  final double waitingQueueMaxWidth;
  final Map<String, Map<String, dynamic>> cachedWorkspaces;
  final AgentWorkspaceSelection? selection;
  final AgentSnapshot? streamSnapshot;
  final Map<String, dynamic>? selectedTask;
  final String? focusTask;
  final List<Map<String, dynamic>> queue;
  final ScrollController queueScroll;
  final AgentThreadController streamController;
  final GlobalKey composerKey;
  final bool showComposer;
  final bool home;
  final bool desktopHomeComposer;
  final bool switching;
  final String? loadingConversationId;
  final bool forking;
  final bool hasPendingSubmission;
  final bool canChooseSendMode;
  final bool canExpandToFullPage;
  final bool hasCloseButton;
  final ValueChanged<AgentLocation> onNavigate;
  final VoidCallback? onOpenHistory;
  final VoidCallback onToggleSidebar;
  final void Function(String taskId, String proposalId) onOpenReview;
  final void Function(String taskId, String proposalId) onLocatePendingOther;
  final void Function(String taskId, {required bool openOutputs})
  onOpenOutputsOrFiles;
  final ValueChanged<String> onOpenTerminal;
  final ValueChanged<String> onOpenTrace;
  final void Function(String taskId, String childId) onOpenSubagent;
  final VoidCallback onOpenSkills;
  final VoidCallback onOpenConnections;
  final VoidCallback onOpenSchedules;
  final VoidCallback onCloseWorkspace;
  final ValueChanged<String> onSelectConversation;
  final VoidCallback? onRenameConversation;
  final Future<Map<String, dynamic>?> Function({String? instruction})?
  onCompactConversation;
  final VoidCallback onCreateConversation;
  final VoidCallback onSettings;
  final VoidCallback? onOpenMemorySettings;
  final VoidCallback? onExpand;
  final VoidCallback? onClose;
  final void Function(String conversationId, Map<String, dynamic> target)?
  onLocateAttention;
  final Widget? mobileTopBar;
  final ValueChanged<String> onFillPrompt;
  final ValueChanged<AgentForkAnchor>? onFork;
  final ValueChanged<String> onScheduledTask;
  final ValueChanged<Map<String, dynamic>> onOpenWorkRef;
  final void Function(String taskId, Map<String, dynamic> output)?
  onOpenWorkspaceOutput;
  final ValueChanged<Map<String, dynamic>> onOpenSentReference;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;
  final ValueChanged<Map<String, dynamic>> onEditQueuedGoal;
  final ValueChanged<String>? onRetryLocalMessage;
  final ValueChanged<String>? onEditLocalMessage;
  final ValueChanged<String>? onDiscardLocalMessage;
  final String? editingTaskId;
  final ValueChanged<Map<String, dynamic>>? onEditLatestTask;
  final Widget Function({
    bool showHeading,
    bool centered,
    EdgeInsetsGeometry padding,
  })
  buildDraftStart;
  final Widget Function({double maxWidth}) buildComposer;
  final Widget Function(Map<String, dynamic> task, Widget? answer, Widget? menu)
  buildRun;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (location.view == AgentView.schedules ||
        location.view == AgentView.runs) {
      return ColoredBox(
        color: Colors.transparent,
        child: AgentScheduleLibrary(
          api: api,
          location: location,
          onNavigate: onNavigate,
          reloadToken: vm.scheduleRevision,
        ),
      );
    }

    return ColoredBox(
      color: Colors.transparent,
      child: Column(
        children: <Widget>[
          if (!home)
            AgentConversationHeader(
              snapshot: vm.snapshot,
              conversations: vm.conversations,
              hideSidebar: usesShellSidebar ? outerCollapsed : hideSidebar,
              sidebarVisible: usesShellSidebar
                  ? (!compact && !outerCollapsed)
                  : sidebarVisible,
              unifiedSidebar: unifiedSidebar,
              heroEmpty: heroEmpty,
              workspaceOpen: workspaceOpen,
              overviewSummary: overviewSummary,
              overviewDockedMode: overviewDockedMode,
              overviewDockedOpen: overviewDockedOpen,
              onToggleOverviewRail: onToggleOverviewRail,
              cachedWorkspaces: cachedWorkspaces,
              approvalMode: vm.approvalMode,
              schedulesCount: vm.schedules?.count ?? 0,
              activeSubagent:
                  selection != null &&
                      selection!.tab == AgentWorkspaceTab.subagents &&
                      selection!.delegatedTaskId != null
                  ? (
                      taskId: selection!.taskId,
                      childId: selection!.delegatedTaskId!,
                    )
                  : null,
              onOpenHistory: compact ? onOpenHistory : null,
              onBackToHome: () => onNavigate(agentLocation(AgentView.home)),
              onToggleSidebar: onToggleSidebar,
              onOpenReview: onOpenReview,
              onLocatePendingOther: onLocatePendingOther,
              onOpenOutputsOrFiles: onOpenOutputsOrFiles,
              onOpenTerminal: onOpenTerminal,
              onOpenTrace: onOpenTrace,
              onOpenSubagent: onOpenSubagent,
              onOpenSkills: onOpenSkills,
              onOpenConnections: onOpenConnections,
              onOpenSchedules: onOpenSchedules,
              onCloseWorkspace: onCloseWorkspace,
              onSelectConversation: onSelectConversation,
              onRenameConversation: onRenameConversation,
              compacting: vm.compacting,
              autoCompacting: vm.autoCompacting,
              switching: switching,
              loadingConversationId: loadingConversationId,
              hasPendingSubmission: hasPendingSubmission,
              onCompactConversation: onCompactConversation,
              onCreateConversation: onCreateConversation,
              onSettings: onSettings,
              onExpand: hasCloseButton && canExpandToFullPage ? onExpand : null,
              onClose: onClose,
            ),
          if (focusTask != null)
            Wrap(
              alignment: WrapAlignment.center,
              children: [
                TextButton.icon(
                  icon: const Icon(LucideIcons.messagesSquare, size: 14),
                  onPressed: () => onSelectConversation(location.conversation!),
                  label: Text(
                    selectedTask == null ? '任务记录不可用 · 查看完整对话' : '当前任务 · 查看完整对话',
                  ),
                ),
              ],
            ),
          if (hasCloseButton)
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          for (final notice in vm.feedback.notices)
            KbBanner(
              message: notice.message,
              tone: KbStatusTone.danger,
              trailing: notice.retry == null
                  ? null
                  : ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: notice.retry,
                      child: const Text('重试'),
                    ),
              rounded: true,
              margin: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          if (desktopHomeComposer)
            Expanded(
              child: AgentHome(
                conversations: vm.conversations,
                loading: vm.loadingConversations,
                onSchedules: () =>
                    onNavigate(agentLocation(AgentView.schedules)),
                onSettings: onSettings,
                onConversation: onSelectConversation,
                onHistory: onOpenHistory ?? () {},
                onLocateAttention: onLocateAttention,
                onNewConversation: onCreateConversation,
                onFillPrompt: onFillPrompt,
                onToggleSidebar: onToggleSidebar,
                sidebarVisible: sidebarVisible,
                starterPills: buildDraftStart(
                  showHeading: false,
                  centered: true,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                ),
                composer: KeyedSubtree(
                  key: composerKey,
                  child: buildComposer(maxWidth: mainColumnMaxWidth),
                ),
              ),
            )
          else ...<Widget>[
            Expanded(
              child: AnimatedSwitcher(
                duration: KbMotion.crossFadeOf(context),
                switchInCurve: KbMotion.curve,
                switchOutCurve: KbMotion.curve,
                transitionBuilder: (child, animation) {
                  final slide = Tween<Offset>(
                    begin: const Offset(0, 0.025),
                    end: Offset.zero,
                  ).animate(animation);
                  return FadeTransition(
                    opacity: animation,
                    child: SlideTransition(position: slide, child: child),
                  );
                },
                child: home
                    ? AgentHome(
                        conversations: vm.conversations,
                        loading: vm.loadingConversations,
                        onSchedules: () =>
                            onNavigate(agentLocation(AgentView.schedules)),
                        onSettings: onSettings,
                        onConversation: onSelectConversation,
                        onHistory: onOpenHistory ?? () {},
                        onLocateAttention: onLocateAttention,
                        onNewConversation: onCreateConversation,
                        onFillPrompt: onFillPrompt,
                        mobileTopBar: mobileTopBar,
                        starterPills: buildDraftStart(
                          showHeading: false,
                          centered: false,
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                        ),
                        composer: null,
                      )
                    : switching &&
                          (streamSnapshot == null ||
                              (loadingConversationId != null &&
                                  streamSnapshot!.conversation['id'] !=
                                      loadingConversationId))
                    ? KeyedSubtree(
                        key: const ValueKey('agent-loading-stage'),
                        child: AgentConversationSkeleton(
                          maxContentWidth: mainColumnMaxWidth,
                        ),
                      )
                    : focusTask != null && selectedTask == null
                    ? const Center(child: Text('未找到该次任务记录'))
                    : heroEmpty
                    ? KeyedSubtree(
                        key: const ValueKey('agent-hero-stage'),
                        child: buildDraftStart(),
                      )
                    : streamSnapshot == null
                    ? KeyedSubtree(
                        key: const ValueKey('agent-panel-empty-stage'),
                        child: buildDraftStart(),
                      )
                    : KeyedSubtree(
                        key: ValueKey(
                          'agent-stream-stage-${streamSnapshot!.conversation['id'] ?? ''}',
                        ),
                        child: AgentThreadView(
                          snapshot: streamSnapshot!,
                          controller: streamController,
                          taskStreamFor: vm.taskStreamListenable,
                          compact: compact || hasCloseButton,
                          maxContentWidth: mainColumnMaxWidth,
                          forkEnabled: !forking,
                          onFork: onFork,
                          onScheduledTask: focusTask == null
                              ? onScheduledTask
                              : null,
                          onOpenWorkRef: onOpenWorkRef,
                          onOpenWorkspaceOutput: onOpenWorkspaceOutput,
                          onOpenSentReference: onOpenSentReference,
                          onShowMaterial: onShowMaterial,
                          onRetryLocalMessage: onRetryLocalMessage,
                          onEditLocalMessage: onEditLocalMessage,
                          onDiscardLocalMessage: onDiscardLocalMessage,
                          hasPendingSubmission: hasPendingSubmission,
                          editingTaskId: editingTaskId,
                          onEditLatestTask: focusTask == null
                              ? onEditLatestTask
                              : null,
                          onOpenSettings: onSettings,
                          onRevokeMemory: vm.revokeMemoryUpdate,
                          onOpenMemorySettings:
                              onOpenMemorySettings ?? onSettings,
                          runBuilder: (_, task, answer, menu) =>
                              buildRun(task, answer, menu),
                        ),
                      ),
              ),
            ),
            if (showComposer && queue.isNotEmpty)
              AgentWaitingQueue(
                tasks: queue,
                scrollController: queueScroll,
                maxHeight: (constraints.maxHeight * 0.18).clamp(32.0, 128.0),
                maxWidth: waitingQueueMaxWidth,
                enabled: canChooseSendMode,
                runningTarget: vm.runningQueueTarget,
                pendingAction: vm.pendingQueueAction,
                onScheduledTask: onScheduledTask,
                onEdit: onEditQueuedGoal,
                onAction: (source, action, target) =>
                    vm.changeQueuedTask(source, action, target: target),
              ),
            if (showComposer)
              KeyedSubtree(
                key: composerKey,
                child: buildComposer(maxWidth: mainColumnMaxWidth),
              ),
          ],
        ],
      ),
    );
  }
}
