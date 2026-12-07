// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_overview_hub_panel.dart';
import 'agent_overview_summary.dart';

/// Main conversation thread & composer max width when no right panel is open.
const double kAgentMainColumnWideMaxWidth = 920.0;

/// Main conversation thread & composer max width when a right panel (docked
/// overview rail or workspace pane) is open.
const double kAgentMainColumnSplitMaxWidth = 768.0;

/// Waiting queue card max width matching the wide single-column composer.
const double kAgentWaitingQueueWideMaxWidth = 892.0;

/// Waiting queue card max width matching the split-view composer.
const double kAgentWaitingQueueSplitMaxWidth = 740.0;

/// Viewport width breakpoint at or above which the right overview rail docks.
const double kAgentDockedOverviewBreakpoint = 1280.0;

/// Fixed logical width of the docked right overview rail.
const double kAgentDockedOverviewWidth = 288.0;

/// Minimum remaining main-column width required before docking the rail.
const double kAgentDockedOverviewMinMainWidth = 420.0;

/// SharedPreferences key storing the user's manual docked-rail collapse choice.
const String kAgentOverviewRailCollapsedPreferenceKey =
    'agent.overviewRailCollapsed';

/// Returns whether the current desktop standalone layout can dock the right
/// overview rail without overlapping the workspace pane or cramping the thread.
bool canDockAgentOverviewRail({
  required bool standalone,
  required bool compact,
  required bool isOverviewRoute,
  required bool isHome,
  required bool hasConversationContent,
  required bool workspaceOpen,
  required double effectiveViewportWidth,
  required double availableBodyWidth,
}) =>
    standalone &&
    !compact &&
    !isOverviewRoute &&
    !isHome &&
    hasConversationContent &&
    !workspaceOpen &&
    effectiveViewportWidth >= kAgentDockedOverviewBreakpoint &&
    availableBodyWidth - kAgentDockedOverviewWidth >=
        kAgentDockedOverviewMinMainWidth;

/// Resolves the adaptive main conversation column max width (`920` when single
/// column, `768` when split with either right panel).
double resolveAgentMainColumnMaxWidth({required bool rightPanelOpen}) =>
    rightPanelOpen
    ? kAgentMainColumnSplitMaxWidth
    : kAgentMainColumnWideMaxWidth;

/// Quiet right-side docked overview rail shown automatically on wide desktop
/// viewports (`>= 1280px`) for non-empty conversations while WorkspacePane is
/// closed.
class AgentDockedOverviewRail extends StatelessWidget {
  const AgentDockedOverviewRail({
    super.key,
    required this.summary,
    required this.onCollapse,
    required this.onOpenReview,
    required this.onOpenOutputsOrFiles,
    required this.onOpenTerminal,
    required this.onOpenTrace,
    required this.onOpenSubagent,
    required this.onOpenSkills,
    required this.onOpenConnections,
    required this.onOpenSchedules,
    required this.onOpenSettings,
    this.onLocatePendingOther,
    this.activeSubagent,
  });

  final AgentOverviewSummary summary;
  final VoidCallback onCollapse;
  final void Function(String taskId, String proposalId) onOpenReview;
  final void Function(String taskId, String proposalId)? onLocatePendingOther;
  final void Function(String taskId, {required bool openOutputs})
  onOpenOutputsOrFiles;
  final ValueChanged<String> onOpenTerminal;
  final ValueChanged<String> onOpenTrace;
  final void Function(String taskId, String childId) onOpenSubagent;
  final VoidCallback onOpenSkills;
  final VoidCallback onOpenConnections;
  final VoidCallback onOpenSchedules;
  final VoidCallback onOpenSettings;
  final ({String taskId, String childId})? activeSubagent;

  static void _noop() {}

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return SizedBox(
      width: kAgentDockedOverviewWidth,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: kb.readingSurface.withValues(alpha: 0.36),
          border: Border(left: BorderSide(color: kb.hairline, width: 0.5)),
        ),
        child: Material(
          color: Colors.transparent,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              WindowDragArea(
                child: SizedBox(
                  height: 48,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 10, 0),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            '概览',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: kb.ink2,
                            ),
                          ),
                        ),
                        WorkspaceIconButton(
                          key: const ValueKey('agent-overview-rail-collapse'),
                          tooltip: '收起概览',
                          icon: LucideIcons.panelRightClose,
                          size: 28,
                          iconSize: 15,
                          onPressed: onCollapse,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
              Expanded(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 16),
                  child: AgentOverviewPanelContent(
                    summary: summary,
                    workspaceOpen: false,
                    mobileSheet: false,
                    showHeader: false,
                    activeSubagent: activeSubagent,
                    onDismiss: _noop,
                    onOpenReview: onOpenReview,
                    onLocatePendingOther: onLocatePendingOther,
                    onOpenOutputsOrFiles: onOpenOutputsOrFiles,
                    onOpenTerminal: onOpenTerminal,
                    onOpenTrace: onOpenTrace,
                    onOpenSubagent: onOpenSubagent,
                    onOpenSkills: onOpenSkills,
                    onOpenConnections: onOpenConnections,
                    onOpenSchedules: onOpenSchedules,
                    onOpenSettings: onOpenSettings,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
