import 'agent_protocol.dart';
import 'agent_workspace_data.dart';

enum AgentWorkspaceTab { outputs, files, subagents, trace, terminal }

typedef AgentWorkspaceSelection = ({
  String taskId,
  AgentWorkspaceTab tab,
  String? outputId,
  AgentOutputVersion? outputVersion,
  String? filePath,
  String? proposalId,
  String? delegatedTaskId,
});

typedef AgentWorkspaceView = ({
  List<Map<String, dynamic>> docProposals,
  List<({AgentWorkspaceTab tab, String label, int count})> visibleTabs,
  AgentWorkspaceTab resolvedTab,
  _AgentWorkspaceObject active,
});

typedef _AgentWorkspaceObject = ({
  Map<String, dynamic>? item,
  Map<String, dynamic>? proposal,
  Map<String, dynamic>? delegatedTask,
  bool isOutput,
  String? outputPath,
  String? filePath,
});

const _noActiveObject = (
  item: null,
  proposal: null,
  delegatedTask: null,
  isOutput: false,
  outputPath: null,
  filePath: null,
);

/// Uses the same selection for the pane contents and the asset loader.
AgentWorkspaceView agentWorkspaceView(
  AgentWorkspaceData? view,
  AgentWorkspaceSelection selection, {
  required bool canReviewProposal,
}) {
  final activeTab = selection.tab;
  if (view == null) {
    return (
      docProposals: const [],
      visibleTabs: const [],
      resolvedTab: activeTab,
      active: _noActiveObject,
    );
  }
  final proposals = _docProposals(view);
  final pinnedOutput =
      selection.outputId != null &&
      activeTab == AgentWorkspaceTab.outputs &&
      selection.proposalId == null;
  final tabs = _visibleTabs(
    view,
    proposals,
    activeTab,
    pinnedOutput: pinnedOutput,
  );
  final resolved = pinnedOutput
      ? activeTab
      : _resolveTab(view, tabs, activeTab, proposals);
  return (
    docProposals: proposals,
    visibleTabs: tabs,
    resolvedTab: resolved,
    active: _resolveActiveObject(
      view,
      resolved,
      proposals,
      selection,
      canReviewProposal: canReviewProposal,
    ),
  );
}

List<Map<String, dynamic>> _docProposals(AgentWorkspaceData view) => view
    .proposals
    .where(
      (proposal) =>
          ['document_edit', 'document_create'].contains(proposal['kind']),
    )
    .toList();

bool _taskHasTraceActivity(Map<String, dynamic> task) {
  final usage = agentMap(task['executionUsage']);
  final toolAttempts = usage['toolAttempts'] ?? task['toolCalls'];
  if (toolAttempts is num && toolAttempts > 0) return true;
  if (agentList(task['liveExecutionItems']).isNotEmpty) return true;
  final modelAttempts = usage['modelAttempts'] ?? task['modelRequests'];
  if (modelAttempts is num && modelAttempts > 0) return true;
  return false;
}

List<({AgentWorkspaceTab tab, String label, int count})> _visibleTabs(
  AgentWorkspaceData view,
  List<Map<String, dynamic>> docProposals,
  AgentWorkspaceTab activeTab, {
  required bool pinnedOutput,
}) {
  final outputCount = view.outputs.length + docProposals.length;
  final outputPaths = {
    for (final output in view.outputs) workspaceFilePath(output),
  }..remove('');
  final hasDistinctFiles =
      view.inputs.isNotEmpty ||
      view.materials.isNotEmpty ||
      view.sandbox.isNotEmpty ||
      view.files.any((f) => !outputPaths.contains(workspaceFilePath(f)));
  final filesCount = view.files.length + view.materials.length;
  final hasFiles =
      hasDistinctFiles ||
      (filesCount > 0 && outputCount == 0) ||
      activeTab == AgentWorkspaceTab.files;
  final hasSubagents =
      view.delegatedTasks.isNotEmpty ||
      activeTab == AgentWorkspaceTab.subagents;
  final hasTrace =
      activeTab == AgentWorkspaceTab.trace ||
      view.delegatedTasks.isNotEmpty ||
      _taskHasTraceActivity(view.task);
  final hasTerminal =
      view.commands.isNotEmpty || activeTab == AgentWorkspaceTab.terminal;
  final hasOutputs =
      pinnedOutput ||
      outputCount > 0 ||
      (activeTab == AgentWorkspaceTab.outputs &&
          !hasFiles &&
          !hasSubagents &&
          !hasTrace &&
          !hasTerminal);

  final outputsLabel = view.outputs.isEmpty && docProposals.isNotEmpty
      ? '审阅'
      : '产物';

  return <({AgentWorkspaceTab tab, String label, int count})>[
    if (hasOutputs)
      (tab: AgentWorkspaceTab.outputs, label: outputsLabel, count: outputCount),
    if (hasFiles)
      (tab: AgentWorkspaceTab.files, label: '文件', count: filesCount),
    if (hasSubagents)
      (
        tab: AgentWorkspaceTab.subagents,
        label: '子任务',
        count: view.delegatedTasks.length,
      ),
    if (hasTrace) (tab: AgentWorkspaceTab.trace, label: '执行过程', count: 0),
    if (hasTerminal)
      (
        tab: AgentWorkspaceTab.terminal,
        label: '终端',
        count: view.commands.length,
      ),
  ];
}

AgentWorkspaceTab _resolveTab(
  AgentWorkspaceData view,
  List<({AgentWorkspaceTab tab, String label, int count})> tabs,
  AgentWorkspaceTab activeTab,
  List<Map<String, dynamic>> proposals,
) {
  if (tabs.any((entry) => entry.tab == activeTab)) {
    // If user landed on outputs by default but there are no outputs/proposals
    // while files, subagents, or terminal exist, jump directly to the first
    // populated tab.
    if (activeTab == AgentWorkspaceTab.outputs &&
        view.outputs.isEmpty &&
        proposals.isEmpty &&
        tabs.length > 1) {
      return tabs
          .firstWhere(
            (entry) => entry.tab != AgentWorkspaceTab.outputs,
            orElse: () => tabs.first,
          )
          .tab;
    }
    return activeTab;
  }
  return tabs.isNotEmpty ? tabs.first.tab : activeTab;
}

_AgentWorkspaceObject _resolveActiveObject(
  AgentWorkspaceData view,
  AgentWorkspaceTab tab,
  List<Map<String, dynamic>> docProposals,
  AgentWorkspaceSelection selection, {
  required bool canReviewProposal,
}) {
  if (tab == AgentWorkspaceTab.terminal || tab == AgentWorkspaceTab.trace) {
    return _noActiveObject;
  }
  if (tab == AgentWorkspaceTab.subagents) {
    final target = selection.delegatedTaskId;
    final selected = target == null
        ? view.delegatedTasks.firstOrNull
        : view.delegatedTasks
                  .where((item) => item['id'] == target)
                  .firstOrNull ??
              view.delegatedTasks.firstOrNull;
    return (
      item: null,
      proposal: null,
      delegatedTask: selected,
      isOutput: false,
      outputPath: null,
      filePath: null,
    );
  }
  if (tab == AgentWorkspaceTab.files) {
    final filesMap = {
      for (final file in view.files) workspaceFilePath(file): file,
    }..remove('');
    final target = selection.filePath;
    final selected = target == null
        ? filesMap.values.firstOrNull
        : findWorkspaceFile(filesMap.values, target);
    return (
      item: selected,
      proposal: null,
      delegatedTask: null,
      isOutput: false,
      outputPath: null,
      filePath: selected == null ? null : workspaceFilePath(selected),
    );
  }
  // Outputs tab (deliverables + document proposals)
  final review =
      docProposals
          .where((item) => item['id'] == selection.proposalId)
          .firstOrNull ??
      (selection.outputId == null && view.outputs.isEmpty && canReviewProposal
          ? docProposals.firstOrNull
          : null);
  if (review != null && canReviewProposal) {
    return (
      item: null,
      proposal: review,
      delegatedTask: null,
      isOutput: false,
      outputPath: null,
      filePath: null,
    );
  }
  final version = selection.outputVersion;
  final selected = selection.outputId == null
      ? view.outputs.firstOrNull
      : [
              ...view.outputs,
              if (version != null) ...agentList(view.task['workspaceOutputs']),
            ]
            .where(
              (item) =>
                  item['id'] == selection.outputId &&
                  (version == null ||
                      (version.version == item['version'] &&
                          (version.sha256 == null ||
                              version.sha256 == item['sha256']))),
            )
            .firstOrNull;
  return (
    item: selected,
    proposal: null,
    delegatedTask: null,
    isOutput: selected != null,
    outputPath: selected?['workspacePath'] as String?,
    filePath: selected == null ? null : workspaceFilePath(selected),
  );
}
