// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_overview_hub_rows.dart';
import 'agent_overview_summary.dart';

class AgentOverviewPanelContent extends StatefulWidget {
  const AgentOverviewPanelContent({
    super.key,
    required this.summary,
    required this.workspaceOpen,
    required this.mobileSheet,
    required this.onDismiss,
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
    this.onCloseWorkspace,
    this.activeSubagent,
    this.showHeader = true,
  });

  final AgentOverviewSummary summary;
  final bool workspaceOpen;
  final bool mobileSheet;
  final bool showHeader;
  final VoidCallback onDismiss;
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
  final VoidCallback? onCloseWorkspace;
  final ({String taskId, String childId})? activeSubagent;

  @override
  State<AgentOverviewPanelContent> createState() =>
      _AgentOverviewPanelContentState();
}

class _AgentOverviewPanelContentState extends State<AgentOverviewPanelContent> {
  static const _defaultVisibleSubagents = 6;

  bool _skillsExpanded = false;
  bool _subagentsExpanded = true;
  bool _showAllSubagents = false;

  void _handleReviewTap() {
    final s = widget.summary;
    widget.onDismiss();
    if (s.pendingDocCount == 0 &&
        s.pendingOtherCount > 0 &&
        s.pendingOtherTarget != null) {
      final target = s.pendingOtherTarget!;
      if (widget.onLocatePendingOther != null) {
        widget.onLocatePendingOther!(target.taskId, target.proposalId);
      } else {
        widget.onOpenReview(target.taskId, target.proposalId);
      }
      return;
    }
    if (s.reviewTarget case final target?) {
      widget.onOpenReview(target.taskId, target.proposalId);
    }
  }

  Widget _buildReviewTrailing(KbTokens kb) {
    final s = widget.summary;
    if (s.pendingDocCount > 0) {
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            '待确认 ${s.pendingDocCount}',
            style: kb.tabularTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: kb.amber,
            ),
          ),
          if (s.autoAppliedDocCount > 0)
            Text(
              ' · 自动 ${s.autoAppliedDocCount}',
              style: kb.tabularTextStyle(fontSize: 12, color: kb.ink2),
            ),
        ],
      );
    }
    if (s.pendingOtherCount > 0) {
      return Text(
        '待处理 ${s.pendingOtherCount}',
        style: kb.tabularTextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: kb.amber,
        ),
      );
    }
    if (s.autoAppliedDocCount > 0) {
      final text = s.totalDocCount > s.autoAppliedDocCount
          ? '共 ${s.totalDocCount} 项'
          : '已自动编辑 ${s.autoAppliedDocCount}';
      return Text(
        text,
        style: kb.tabularTextStyle(fontSize: 12, color: kb.ink2),
      );
    }
    if (s.totalDocCount > 0) {
      return Text(
        '${s.totalDocCount} 项变更',
        style: kb.tabularTextStyle(fontSize: 12, color: kb.ink2),
      );
    }
    return Text('暂无', style: kb.tabularTextStyle(fontSize: 12, color: kb.ink3));
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final s = widget.summary;
    final mobile = widget.mobileSheet;
    final subagents = s.subagents;
    final visibleSubagents =
        _showAllSubagents || subagents.length <= _defaultVisibleSubagents
        ? subagents
        : subagents.take(_defaultVisibleSubagents).toList();
    final hiddenCount = subagents.length - visibleSubagents.length;

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (widget.showHeader)
          Padding(
            padding: EdgeInsets.fromLTRB(
              mobile ? 16 : 12,
              mobile ? 2 : 4,
              mobile ? 12 : 8,
              mobile ? 8 : 6,
            ),
            child: Row(
              children: <Widget>[
                Text(
                  '概览',
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: kb.ink2,
                  ),
                ),
                const Spacer(),
                if (widget.workspaceOpen && widget.onCloseWorkspace != null)
                  AgentOverviewTextAction(
                    label: '收起工作区',
                    onTap: () {
                      widget.onDismiss();
                      widget.onCloseWorkspace!();
                    },
                  ),
              ],
            ),
          ),
        AgentOverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-review'),
          icon: LucideIcons.filePenLine,
          label: '审阅与变更',
          mobile: mobile,
          enabled: s.hasReviewTarget,
          current: s.reviewNeedsAttention,
          trailing: _buildReviewTrailing(kb),
          onTap: s.hasReviewTarget ? _handleReviewTap : null,
        ),
        AgentOverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-outputs'),
          icon: LucideIcons.layers,
          label: '产物与文件',
          mobile: mobile,
          enabled: s.hasOutputsOrFiles && s.outputsOrFilesTargetTaskId != null,
          trailing: Text(
            s.outputsTrailingLabel,
            style: kb.tabularTextStyle(
              fontSize: 12,
              color: s.hasOutputsOrFiles ? kb.ink2 : kb.ink3,
            ),
          ),
          onTap: s.hasOutputsOrFiles && s.outputsOrFilesTargetTaskId != null
              ? () {
                  widget.onDismiss();
                  widget.onOpenOutputsOrFiles(
                    s.outputsOrFilesTargetTaskId!,
                    openOutputs: s.outputsOrFilesOpensOutputs,
                  );
                }
              : null,
        ),
        AgentOverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-terminal'),
          icon: LucideIcons.terminal,
          label: '终端',
          mobile: mobile,
          enabled: s.hasTerminal,
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (s.runningCommandCount > 0) ...<Widget>[
                KbBreathingDot(color: kb.amber, size: 6, breathing: true),
                const SizedBox(width: 6),
              ],
              Text(
                s.terminalTrailingLabel,
                style: kb.tabularTextStyle(
                  fontSize: 12,
                  color: s.hasTerminal ? kb.ink2 : kb.ink3,
                ),
              ),
            ],
          ),
          onTap: s.hasTerminal
              ? () {
                  widget.onDismiss();
                  widget.onOpenTerminal(s.terminalTargetTaskId!);
                }
              : null,
        ),
        AgentOverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-trace'),
          icon: LucideIcons.activity,
          label: '执行轨迹',
          mobile: mobile,
          enabled: s.hasTrace,
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (s.hasRunningTask) ...<Widget>[
                KbBreathingDot(color: kb.amber, size: 6, breathing: true),
                const SizedBox(width: 6),
              ],
              Text(
                s.traceTrailingLabel,
                style: kb.tabularTextStyle(
                  fontSize: 12,
                  color: s.hasTrace ? kb.ink2 : kb.ink3,
                ),
              ),
            ],
          ),
          onTap: s.hasTrace
              ? () {
                  widget.onDismiss();
                  widget.onOpenTrace(s.traceTargetTaskId!);
                }
              : null,
        ),
        AgentOverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-skills'),
          icon: LucideIcons.blocks,
          label: '技能与连接',
          mobile: mobile,
          enabled: true,
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (s.skillsHintLabel.isNotEmpty) ...<Widget>[
                Text(
                  s.skillsHintLabel,
                  style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink3),
                ),
                const SizedBox(width: 4),
              ],
              AnimatedRotation(
                turns: _skillsExpanded ? 0.25 : 0.0,
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                child: Icon(LucideIcons.chevronRight, size: 13, color: kb.ink3),
              ),
            ],
          ),
          onTap: () => setState(() => _skillsExpanded = !_skillsExpanded),
        ),
        KbAnimatedDisclosure(
          expanded: _skillsExpanded,
          child: _skillsExpanded
              ? Padding(
                  padding: EdgeInsets.only(
                    left: mobile ? 18 : 14,
                    top: 2,
                    bottom: 4,
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      AgentOverviewSubActionRow(
                        key: const ValueKey('agent-overview-action-skills'),
                        icon: LucideIcons.sparkles,
                        label: '技能管理',
                        mobile: mobile,
                        onTap: () {
                          widget.onDismiss();
                          widget.onOpenSkills();
                        },
                      ),
                      AgentOverviewSubActionRow(
                        key: const ValueKey(
                          'agent-overview-action-connections',
                        ),
                        icon: LucideIcons.plug,
                        label: 'MCP 连接与授权',
                        mobile: mobile,
                        onTap: () {
                          widget.onDismiss();
                          widget.onOpenConnections();
                        },
                      ),
                      AgentOverviewSubActionRow(
                        key: const ValueKey('agent-overview-action-schedules'),
                        icon: LucideIcons.calendarClock,
                        label: '定时任务',
                        trailingText: s.schedulesCount > 0
                            ? '${s.schedulesCount}'
                            : null,
                        mobile: mobile,
                        onTap: () {
                          widget.onDismiss();
                          widget.onOpenSchedules();
                        },
                      ),
                      AgentOverviewSubActionRow(
                        key: const ValueKey('agent-overview-action-settings'),
                        icon: LucideIcons.slidersHorizontal,
                        label: '全部 Agent 设置',
                        mobile: mobile,
                        onTap: () {
                          widget.onDismiss();
                          widget.onOpenSettings();
                        },
                      ),
                    ],
                  ),
                )
              : null,
        ),
        if (subagents.isNotEmpty)
          AgentOverviewSubagentsSection(
            subagents: subagents,
            visibleSubagents: visibleSubagents,
            hiddenCount: hiddenCount,
            expanded: _subagentsExpanded,
            mobile: mobile,
            activeSubagent: widget.activeSubagent,
            onToggleExpanded: () =>
                setState(() => _subagentsExpanded = !_subagentsExpanded),
            onShowAll: () => setState(() => _showAllSubagents = true),
            onOpenSubagent: (taskId, childId) {
              widget.onDismiss();
              widget.onOpenSubagent(taskId, childId);
            },
          ),
      ],
    );
  }
}
