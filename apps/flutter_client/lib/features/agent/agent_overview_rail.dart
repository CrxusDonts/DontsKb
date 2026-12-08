// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_overview_hub_panel.dart';
import 'agent_overview_summary.dart';

/// Main conversation thread & composer max width when WorkspacePane is closed.
const double kAgentMainColumnWideMaxWidth = 960.0;

/// Main conversation thread & composer max width when WorkspacePane is split open.
const double kAgentMainColumnSplitMaxWidth = 768.0;

/// Waiting queue card max width matching the wide composer.
const double kAgentWaitingQueueWideMaxWidth = 932.0;

/// Waiting queue card max width matching the split-view composer.
const double kAgentWaitingQueueSplitMaxWidth = 740.0;

/// Viewport width breakpoint at or above which the floating overview card docks.
const double kAgentDockedOverviewBreakpoint = 1280.0;

/// Fixed logical width of the floating right overview card.
const double kAgentDockedOverviewWidth = 272.0;

/// Outer right margin applied to the floating overview card wrapper.
const double kAgentDockedOverviewOuterWidth = 284.0;

/// Minimum remaining main-column width required before showing the floating card.
const double kAgentDockedOverviewMinMainWidth = 420.0;

/// SharedPreferences key storing the user's manual floating-overview collapse choice.
const String kAgentOverviewRailCollapsedPreferenceKey =
    'agent.overviewRailCollapsed';

/// Returns whether the current desktop standalone layout can show the floating
/// right overview card without overlapping WorkspacePane or cramping the thread.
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
    availableBodyWidth - kAgentDockedOverviewOuterWidth >=
        kAgentDockedOverviewMinMainWidth;

/// Resolves the adaptive main conversation column max width (`960` when
/// WorkspacePane is closed, `768` when split with WorkspacePane).
double resolveAgentMainColumnMaxWidth({required bool rightPanelOpen}) =>
    rightPanelOpen
    ? kAgentMainColumnSplitMaxWidth
    : kAgentMainColumnWideMaxWidth;

/// Compact, content-sized floating overview card shown at the top-right on wide
/// desktop viewports (`>= 1280px`) for non-empty conversations while
/// WorkspacePane is closed.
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
    return Align(
      alignment: Alignment.topRight,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(0, 10, 12, 12),
        child: SizedBox(
          key: const ValueKey('agent-docked-overview-card'),
          width: kAgentDockedOverviewWidth,
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: kb.surface.withValues(alpha: 0.94),
              borderRadius: kb.borderRadiusPanel,
              border: Border.all(color: kb.hairline, width: 0.5),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.06),
                  blurRadius: 20,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: ClipRRect(
              borderRadius: kb.borderRadiusPanel,
              child: Material(
                color: Colors.transparent,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    WindowDragArea(
                      child: SizedBox(
                        height: 40,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(14, 0, 8, 0),
                          child: Row(
                            children: <Widget>[
                              Text(
                                '概览',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: kb.ink2,
                                ),
                              ),
                              if (summary.totalPendingCount > 0) ...<Widget>[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.accentSoft,
                                    borderRadius: kb.borderRadiusFull,
                                  ),
                                  child: Text(
                                    '${summary.totalPendingCount} 待确认',
                                    style: kb.uiTextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w500,
                                      color: kb.accentFg,
                                    ),
                                  ),
                                ),
                              ] else if (summary.runningActivityCount > 0) ...<Widget>[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.well,
                                    borderRadius: kb.borderRadiusFull,
                                  ),
                                  child: Text(
                                    '${summary.runningActivityCount} 运行中',
                                    style: kb.uiTextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w500,
                                      color: kb.amber,
                                    ),
                                  ),
                                ),
                              ],
                              const Spacer(),
                              WorkspaceIconButton(
                                key: const ValueKey(
                                  'agent-overview-rail-collapse',
                                ),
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
                    Flexible(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.all(6),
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
          ),
        ),
      ),
    );
  }
}
