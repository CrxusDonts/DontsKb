import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_overview_summary.dart';
import 'agent_ui_kit.dart';

/// Top-right 「概览」 (Overview) hub hosting a WebView-safe desktop
/// [ShadPopover] (`>= 680px`) or Native mobile Bottom Sheet (`< 680px`).
///
/// Platform View Guardrail:
/// Whenever [avoidBackdropBlur] is `true` (`workspaceOpen || isCompanion`),
/// the desktop popover strictly uses blur-free [KbGlassPanel.reading] so
/// embedded `WKWebView` / `AppKitView` / `AndroidViewSurface` views never suffer
/// backdrop blur compositing artifacts.
class AgentOverviewHub extends StatefulWidget {
  const AgentOverviewHub({
    super.key,
    required this.summary,
    required this.workspaceOpen,
    required this.avoidBackdropBlur,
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
    this.companion = false,
    this.iconOnly = false,
    this.narrowBadge = false,
  });

  final AgentOverviewSummary summary;
  final bool workspaceOpen;
  final bool avoidBackdropBlur;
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
  final bool companion;
  final bool iconOnly;
  final bool narrowBadge;

  @override
  State<AgentOverviewHub> createState() => _AgentOverviewHubState();
}

class _AgentOverviewHubState extends State<AgentOverviewHub> {
  final _popoverController = ShadPopoverController();
  bool _popoverOpen = false;
  bool _sheetOpen = false;

  @override
  void initState() {
    super.initState();
    _popoverController.addListener(_syncPopoverOpen);
  }

  @override
  void dispose() {
    _popoverController
      ..removeListener(_syncPopoverOpen)
      ..dispose();
    super.dispose();
  }

  void _syncPopoverOpen() {
    final next = _popoverController.isOpen;
    if (next != _popoverOpen && mounted) {
      setState(() => _popoverOpen = next);
    }
  }

  void _closeOverlay(BuildContext? sheetContext) {
    if (sheetContext != null) {
      Navigator.of(sheetContext).pop();
    } else {
      _popoverController.hide();
    }
  }

  Future<void> _openMobileSheet(BuildContext context) async {
    if (_sheetOpen) return;
    setState(() => _sheetOpen = true);
    try {
      await showKbBottomSheet<void>(
        context: context,
        builder: (sheetContext) {
          final size = MediaQuery.sizeOf(sheetContext);
          return ensureKbShadTheme(
            sheetContext,
            child: SafeArea(
              top: false,
              child: ConstrainedBox(
                constraints: BoxConstraints(maxHeight: size.height * 0.78),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    const KbSheetGrabber(),
                    Flexible(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(10, 0, 10, 12),
                        child: _AgentOverviewPanelContent(
                          summary: widget.summary,
                          workspaceOpen: widget.workspaceOpen,
                          mobileSheet: true,
                          activeSubagent: widget.activeSubagent,
                          onDismiss: () => _closeOverlay(sheetContext),
                          onOpenReview: widget.onOpenReview,
                          onLocatePendingOther: widget.onLocatePendingOther,
                          onOpenOutputsOrFiles: widget.onOpenOutputsOrFiles,
                          onOpenTerminal: widget.onOpenTerminal,
                          onOpenTrace: widget.onOpenTrace,
                          onOpenSubagent: widget.onOpenSubagent,
                          onOpenSkills: widget.onOpenSkills,
                          onOpenConnections: widget.onOpenConnections,
                          onOpenSchedules: widget.onOpenSchedules,
                          onOpenSettings: widget.onOpenSettings,
                          onCloseWorkspace: widget.onCloseWorkspace,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      );
    } finally {
      if (mounted) setState(() => _sheetOpen = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final compact = isCompactViewport(context);
    final trigger = AgentOverviewTrigger(
      key: const ValueKey('agent-overview-trigger'),
      summary: widget.summary,
      popoverOpen: compact ? _sheetOpen : _popoverOpen,
      workspaceOpen: widget.workspaceOpen,
      compact: compact,
      iconOnly: widget.iconOnly,
      narrowBadge: compact || widget.companion || widget.narrowBadge,
      onTap: compact
          ? () => unawaited(_openMobileSheet(context))
          : _popoverController.toggle,
    );

    if (compact) {
      return trigger;
    }

    final kb = context.kb;
    final viewportWidth = MediaQuery.sizeOf(context).width;
    final popoverWidth = widget.companion
        ? (viewportWidth - 24).clamp(240.0, 300.0)
        : 320.0;

    return ShadPopover(
      controller: _popoverController,
      closeOnTapOutside: true,
      anchor: const ShadAnchorAuto(
        offset: Offset(0, 8),
        followerAnchor: Alignment.bottomLeft,
        targetAnchor: Alignment.bottomRight,
        fallback: ShadAnchorAuto(
          offset: Offset(0, -8),
          followerAnchor: Alignment.topLeft,
          targetAnchor: Alignment.topRight,
        ),
      ),
      effects: KbMotion.overlayInEffects(context),
      reverseDuration: KbMotion.overlayOf(context),
      padding: EdgeInsets.zero,
      shadows: const <BoxShadow>[],
      decoration: const ShadDecoration(
        color: Colors.transparent,
        border: ShadBorder.none,
        shadows: <BoxShadow>[],
      ),
      popover: (_) {
        final content = Material(
          color: Colors.transparent,
          child: _AgentOverviewPanelContent(
            summary: widget.summary,
            workspaceOpen: widget.workspaceOpen,
            mobileSheet: false,
            activeSubagent: widget.activeSubagent,
            onDismiss: () => _closeOverlay(null),
            onOpenReview: widget.onOpenReview,
            onLocatePendingOther: widget.onLocatePendingOther,
            onOpenOutputsOrFiles: widget.onOpenOutputsOrFiles,
            onOpenTerminal: widget.onOpenTerminal,
            onOpenTrace: widget.onOpenTrace,
            onOpenSubagent: widget.onOpenSubagent,
            onOpenSkills: widget.onOpenSkills,
            onOpenConnections: widget.onOpenConnections,
            onOpenSchedules: widget.onOpenSchedules,
            onOpenSettings: widget.onOpenSettings,
            onCloseWorkspace: widget.onCloseWorkspace,
          ),
        );
        if (widget.avoidBackdropBlur) {
          return KbGlassPanel.reading(
            key: const ValueKey('agent-overview-popover-surface'),
            width: popoverWidth,
            radius: kb.radiusPanel,
            shadows: kb.shadowOverlay,
            padding: const EdgeInsets.all(8),
            child: content,
          );
        }
        return KbGlassPanel.chrome(
          key: const ValueKey('agent-overview-popover-surface'),
          width: popoverWidth,
          radius: kb.radiusPanel,
          shadows: kb.shadowOverlay,
          padding: const EdgeInsets.all(8),
          child: content,
        );
      },
      child: trigger,
    );
  }
}

/// Top-right 「概览」 capsule trigger supporting all four visual states
/// (`idle-empty`, `idle`, `attention`, `active`).
class AgentOverviewTrigger extends StatefulWidget {
  const AgentOverviewTrigger({
    super.key,
    required this.summary,
    required this.popoverOpen,
    required this.workspaceOpen,
    required this.onTap,
    this.compact = false,
    this.iconOnly = false,
    this.narrowBadge = false,
  });

  final AgentOverviewSummary summary;
  final bool popoverOpen;
  final bool workspaceOpen;
  final VoidCallback onTap;
  final bool compact;
  final bool iconOnly;
  final bool narrowBadge;

  @override
  State<AgentOverviewTrigger> createState() => _AgentOverviewTriggerState();
}

class _AgentOverviewTriggerState extends State<AgentOverviewTrigger> {
  bool _hovered = false;
  bool _pressed = false;

  String get _semanticLabel {
    final s = widget.summary;
    if (s.totalPendingCount > 0) {
      return '概览，${s.totalPendingCount} 项待确认';
    }
    if (s.runningSubagentCount > 0 && s.runningCommandCount == 0) {
      return '概览，${s.runningSubagentCount} 个子智能体运行中';
    }
    if (s.runningActivityCount > 0) {
      return '概览，${s.runningActivityCount} 项运行中';
    }
    return '概览';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final s = widget.summary;
    final reduced = KbMotion.isReduced(context);
    final hasPending = s.totalPendingCount > 0;
    final hasRunning = !hasPending && s.runningActivityCount > 0;
    final isEmpty = s.isEmpty;

    final Color bg;
    if (widget.workspaceOpen && !widget.popoverOpen) {
      bg = kb.well;
    } else if (_hovered || _pressed) {
      bg = Color.alphaBlend(kb.hover, kb.glassFallback);
    } else {
      bg = kb.glassFallback;
    }

    final Color borderColor;
    final double borderWidth;
    if (hasPending) {
      borderColor = kb.amber.withValues(alpha: 0.35);
      borderWidth = 1.0;
    } else if (widget.popoverOpen) {
      borderColor = kb.amber.withValues(alpha: 0.30);
      borderWidth = 1.0;
    } else {
      borderColor = kb.rimFlat;
      borderWidth = 0.5;
    }

    final iconColor = widget.popoverOpen || widget.workspaceOpen
        ? kb.amber
        : kb.ink2;
    final textColor = isEmpty && !widget.popoverOpen && !_hovered
        ? kb.ink2
        : kb.ink;

    final String labelText;
    if (hasPending) {
      labelText = '概览 · ${s.totalPendingCount}';
    } else if (hasRunning && !widget.narrowBadge) {
      labelText = '概览 · ${s.runningActivityCount} 运行中';
    } else {
      labelText = '概览';
    }

    final minHeight = widget.compact ? 44.0 : 32.0;

    return Semantics(
      button: true,
      expanded: widget.popoverOpen,
      selected: widget.workspaceOpen || widget.popoverOpen,
      label: _semanticLabel,
      child: Tooltip(
        message: _semanticLabel,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _pressed && !reduced ? 0.97 : 1.0,
              duration: KbMotion.pressOf(context),
              curve: KbMotion.curve,
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                constraints: BoxConstraints(
                  minHeight: minHeight,
                  minWidth: widget.compact
                      ? 44.0
                      : (widget.iconOnly ? 32.0 : 0),
                ),
                padding: EdgeInsets.symmetric(
                  horizontal: widget.iconOnly ? 8 : (widget.compact ? 12 : 11),
                  vertical: widget.compact ? 8 : 5,
                ),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: kb.borderRadiusFull,
                  border: Border.all(color: borderColor, width: borderWidth),
                ),
                child: Center(
                  widthFactor: 1,
                  heightFactor: 1,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (hasPending) ...<Widget>[
                        KbBreathingDot(
                          color: kb.amber,
                          size: 6,
                          breathing: false,
                        ),
                        const SizedBox(width: 6),
                      ] else if (hasRunning) ...<Widget>[
                        KbBreathingDot(
                          color: kb.amber,
                          size: 6,
                          breathing: true,
                        ),
                        const SizedBox(width: 6),
                      ],
                      Icon(LucideIcons.layoutGrid, size: 14, color: iconColor),
                      if (!widget.iconOnly) ...<Widget>[
                        const SizedBox(width: 6),
                        Text(
                          labelText,
                          maxLines: 1,
                          softWrap: false,
                          style: kb.tabularTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: textColor,
                          ),
                        ),
                        const SizedBox(width: 4),
                        AnimatedRotation(
                          turns: widget.popoverOpen ? 0.5 : 0.0,
                          duration: KbMotion.fastOf(context),
                          curve: KbMotion.curve,
                          child: Icon(
                            LucideIcons.chevronDown,
                            size: 12,
                            color: kb.ink2,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AgentOverviewPanelContent extends StatefulWidget {
  const _AgentOverviewPanelContent({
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
  });

  final AgentOverviewSummary summary;
  final bool workspaceOpen;
  final bool mobileSheet;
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
  State<_AgentOverviewPanelContent> createState() =>
      _AgentOverviewPanelContentState();
}

class _AgentOverviewPanelContentState
    extends State<_AgentOverviewPanelContent> {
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
                _OverviewTextAction(
                  label: '收起工作区',
                  onTap: () {
                    widget.onDismiss();
                    widget.onCloseWorkspace!();
                  },
                ),
            ],
          ),
        ),
        _OverviewPrimaryRow(
          key: const ValueKey('agent-overview-row-review'),
          icon: LucideIcons.filePenLine,
          label: '审阅与变更',
          mobile: mobile,
          enabled: s.hasReviewTarget,
          current: s.reviewNeedsAttention,
          trailing: _buildReviewTrailing(kb),
          onTap: s.hasReviewTarget ? _handleReviewTap : null,
        ),
        _OverviewPrimaryRow(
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
        _OverviewPrimaryRow(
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
        _OverviewPrimaryRow(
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
        _OverviewPrimaryRow(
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
                      _OverviewSubActionRow(
                        key: const ValueKey('agent-overview-action-skills'),
                        icon: LucideIcons.sparkles,
                        label: '技能管理',
                        mobile: mobile,
                        onTap: () {
                          widget.onDismiss();
                          widget.onOpenSkills();
                        },
                      ),
                      _OverviewSubActionRow(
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
                      _OverviewSubActionRow(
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
                      _OverviewSubActionRow(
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
        if (subagents.isNotEmpty) ...<Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 6),
            child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          ),
          InkWell(
            key: const ValueKey('agent-overview-subagents-toggle'),
            borderRadius: kb.borderRadiusRibbon,
            onTap: () =>
                setState(() => _subagentsExpanded = !_subagentsExpanded),
            child: Container(
              constraints: BoxConstraints(minHeight: mobile ? 44 : 32),
              padding: EdgeInsets.symmetric(
                horizontal: mobile ? 16 : 12,
                vertical: 4,
              ),
              child: Row(
                children: <Widget>[
                  Text(
                    '子智能体',
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.ink,
                    ),
                  ),
                  const Spacer(),
                  Text(
                    '${subagents.length}',
                    style: kb.tabularTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: kb.ink2,
                    ),
                  ),
                  const SizedBox(width: 4),
                  AnimatedRotation(
                    turns: _subagentsExpanded ? 0.0 : -0.25,
                    duration: KbMotion.fastOf(context),
                    curve: KbMotion.curve,
                    child: Icon(
                      LucideIcons.chevronDown,
                      size: 13,
                      color: kb.ink2,
                    ),
                  ),
                ],
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _subagentsExpanded,
            child: _subagentsExpanded
                ? Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      ConstrainedBox(
                        constraints: BoxConstraints(
                          maxHeight: mobile ? 360 : 300,
                        ),
                        child: SingleChildScrollView(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: <Widget>[
                              for (final entry in visibleSubagents)
                                _OverviewSubagentRow(
                                  key: ValueKey(
                                    'agent-overview-subagent-${entry.taskId}-${entry.childId}',
                                  ),
                                  entry: entry,
                                  mobile: mobile,
                                  selected:
                                      widget.activeSubagent != null &&
                                      widget.activeSubagent!.taskId ==
                                          entry.taskId &&
                                      widget.activeSubagent!.childId ==
                                          entry.childId,
                                  onTap: () {
                                    widget.onDismiss();
                                    widget.onOpenSubagent(
                                      entry.taskId,
                                      entry.childId,
                                    );
                                  },
                                ),
                            ],
                          ),
                        ),
                      ),
                      if (hiddenCount > 0)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: InkWell(
                            key: const ValueKey(
                              'agent-overview-subagents-more',
                            ),
                            borderRadius: kb.borderRadiusRibbon,
                            onTap: () =>
                                setState(() => _showAllSubagents = true),
                            child: Container(
                              constraints: BoxConstraints(
                                minHeight: mobile ? 44 : 32,
                              ),
                              alignment: Alignment.center,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              child: Text(
                                '展开其余 $hiddenCount 个子智能体',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                  color: kb.ink2,
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  )
                : null,
          ),
        ],
      ],
    );
  }
}

class _OverviewTextAction extends StatelessWidget {
  const _OverviewTextAction({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return InkWell(
      borderRadius: kb.borderRadiusFull,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        child: Text(
          label,
          style: kb.uiTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w500,
            color: kb.ink2,
          ),
        ),
      ),
    );
  }
}

class _OverviewPrimaryRow extends StatefulWidget {
  const _OverviewPrimaryRow({
    super.key,
    required this.icon,
    required this.label,
    required this.trailing,
    required this.mobile,
    required this.enabled,
    this.current = false,
    this.onTap,
  });

  final IconData icon;
  final String label;
  final Widget trailing;
  final bool mobile;
  final bool enabled;
  final bool current;
  final VoidCallback? onTap;

  @override
  State<_OverviewPrimaryRow> createState() => _OverviewPrimaryRowState();
}

class _OverviewPrimaryRowState extends State<_OverviewPrimaryRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.enabled && widget.onTap != null;
    final iconColor = !widget.enabled
        ? kb.ink3
        : widget.current
        ? kb.amber
        : kb.ink2;
    final textColor = !widget.enabled ? kb.ink3 : kb.ink;
    final bgColor = widget.current
        ? (_hovered ? kb.well : kb.accentSoft.withValues(alpha: 0.45))
        : (interactive && _hovered ? kb.hover : Colors.transparent);

    return Semantics(
      button: interactive,
      enabled: interactive,
      child: MouseRegion(
        cursor: interactive ? SystemMouseCursors.click : MouseCursor.defer,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: interactive ? widget.onTap : null,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            constraints: BoxConstraints(minHeight: widget.mobile ? 54 : 40),
            padding: EdgeInsets.symmetric(
              horizontal: widget.mobile ? 16 : 12,
              vertical: widget.mobile ? 10 : 7,
            ),
            decoration: BoxDecoration(
              color: bgColor,
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              children: <Widget>[
                Icon(
                  widget.icon,
                  size: widget.mobile ? 18 : 16,
                  color: iconColor,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    widget.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.mobile ? 14 : 13.5,
                      fontWeight: widget.current
                          ? FontWeight.w600
                          : FontWeight.w500,
                      color: textColor,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                widget.trailing,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _OverviewSubActionRow extends StatefulWidget {
  const _OverviewSubActionRow({
    super.key,
    required this.icon,
    required this.label,
    required this.mobile,
    required this.onTap,
    this.trailingText,
  });

  final IconData icon;
  final String label;
  final bool mobile;
  final VoidCallback onTap;
  final String? trailingText;

  @override
  State<_OverviewSubActionRow> createState() => _OverviewSubActionRowState();
}

class _OverviewSubActionRowState extends State<_OverviewSubActionRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            constraints: BoxConstraints(minHeight: widget.mobile ? 46 : 34),
            padding: EdgeInsets.symmetric(
              horizontal: widget.mobile ? 12 : 10,
              vertical: 6,
            ),
            decoration: BoxDecoration(
              color: _hovered ? kb.hover : Colors.transparent,
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              children: <Widget>[
                Icon(widget.icon, size: 15, color: kb.ink2),
                const SizedBox(width: 9),
                Expanded(
                  child: Text(
                    widget.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.mobile ? 13.5 : 13,
                      fontWeight: FontWeight.w400,
                      color: kb.ink,
                    ),
                  ),
                ),
                if (widget.trailingText case final trailing?) ...<Widget>[
                  const SizedBox(width: 8),
                  Text(
                    trailing,
                    style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink2),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _OverviewSubagentRow extends StatefulWidget {
  const _OverviewSubagentRow({
    super.key,
    required this.entry,
    required this.mobile,
    required this.selected,
    required this.onTap,
  });

  final AgentOverviewSubagentEntry entry;
  final bool mobile;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_OverviewSubagentRow> createState() => _OverviewSubagentRowState();
}

class _OverviewSubagentRowState extends State<_OverviewSubagentRow> {
  bool _hovered = false;

  Widget _buildStatusIcon(KbTokens kb) {
    final e = widget.entry;
    if (e.isRunning) {
      return SizedBox(
        width: 15,
        height: 15,
        child: Center(
          child: KbBreathingDot(color: kb.amber, size: 8, breathing: true),
        ),
      );
    }
    if (e.isSucceeded) {
      return Icon(LucideIcons.circleCheck, size: 15, color: kb.success);
    }
    if (e.isTimeout) {
      return Icon(LucideIcons.clock, size: 15, color: kb.danger);
    }
    if (e.isFailed) {
      return Icon(LucideIcons.circleAlert, size: 15, color: kb.danger);
    }
    return Icon(LucideIcons.ban, size: 15, color: kb.ink3);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final e = widget.entry;
    final trailingColor = e.isFailed
        ? kb.danger
        : e.isRunning
        ? kb.amber
        : e.isCancelled
        ? kb.ink3
        : kb.ink2;

    return Semantics(
      button: true,
      selected: widget.selected,
      child: Tooltip(
        message: e.goal.isNotEmpty ? e.goal : e.role,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              constraints: BoxConstraints(minHeight: widget.mobile ? 48 : 36),
              padding: EdgeInsets.symmetric(
                horizontal: widget.mobile ? 16 : 12,
                vertical: 6,
              ),
              decoration: BoxDecoration(
                color: widget.selected
                    ? kb.well
                    : _hovered
                    ? kb.hover
                    : Colors.transparent,
                borderRadius: kb.borderRadiusRibbon,
              ),
              child: Row(
                children: <Widget>[
                  _buildStatusIcon(kb),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Text(
                      e.displayTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: widget.mobile ? 13.5 : 12.5,
                        fontWeight: widget.selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                        color: widget.selected ? kb.ink : kb.ink,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    e.trailingLabel,
                    maxLines: 1,
                    softWrap: false,
                    style: kb.tabularTextStyle(
                      fontSize: 11.5,
                      fontWeight: e.isFailed || e.isRunning
                          ? FontWeight.w500
                          : FontWeight.w400,
                      color: trailingColor,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
