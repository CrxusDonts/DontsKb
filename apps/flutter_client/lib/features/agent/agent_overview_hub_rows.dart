// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_overview_summary.dart';

class AgentOverviewTextAction extends StatelessWidget {
  const AgentOverviewTextAction({
    super.key,
    required this.label,
    required this.onTap,
  });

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

class AgentOverviewPrimaryRow extends StatefulWidget {
  const AgentOverviewPrimaryRow({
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
  State<AgentOverviewPrimaryRow> createState() =>
      _AgentOverviewPrimaryRowState();
}

class _AgentOverviewPrimaryRowState extends State<AgentOverviewPrimaryRow> {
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

class AgentOverviewSubActionRow extends StatefulWidget {
  const AgentOverviewSubActionRow({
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
  State<AgentOverviewSubActionRow> createState() =>
      _AgentOverviewSubActionRowState();
}

class _AgentOverviewSubActionRowState extends State<AgentOverviewSubActionRow> {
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

class AgentOverviewSubagentsSection extends StatelessWidget {
  const AgentOverviewSubagentsSection({
    super.key,
    required this.subagents,
    required this.visibleSubagents,
    required this.hiddenCount,
    required this.expanded,
    required this.mobile,
    required this.activeSubagent,
    required this.onToggleExpanded,
    required this.onShowAll,
    required this.onOpenSubagent,
  });

  final List<AgentOverviewSubagentEntry> subagents;
  final List<AgentOverviewSubagentEntry> visibleSubagents;
  final int hiddenCount;
  final bool expanded;
  final bool mobile;
  final ({String taskId, String childId})? activeSubagent;
  final VoidCallback onToggleExpanded;
  final VoidCallback onShowAll;
  final void Function(String taskId, String childId) onOpenSubagent;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 6),
          child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
        ),
        InkWell(
          key: const ValueKey('agent-overview-subagents-toggle'),
          borderRadius: kb.borderRadiusRibbon,
          onTap: onToggleExpanded,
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
                  turns: expanded ? 0.0 : -0.25,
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
          expanded: expanded,
          child: expanded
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
                              AgentOverviewSubagentRow(
                                key: ValueKey(
                                  'agent-overview-subagent-${entry.taskId}-${entry.childId}',
                                ),
                                entry: entry,
                                mobile: mobile,
                                selected:
                                    activeSubagent != null &&
                                    activeSubagent!.taskId == entry.taskId &&
                                    activeSubagent!.childId == entry.childId,
                                onTap: () =>
                                    onOpenSubagent(entry.taskId, entry.childId),
                              ),
                          ],
                        ),
                      ),
                    ),
                    if (hiddenCount > 0)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: InkWell(
                          key: const ValueKey('agent-overview-subagents-more'),
                          borderRadius: kb.borderRadiusRibbon,
                          onTap: onShowAll,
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
    );
  }
}

class AgentOverviewSubagentRow extends StatefulWidget {
  const AgentOverviewSubagentRow({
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
  State<AgentOverviewSubagentRow> createState() =>
      _AgentOverviewSubagentRowState();
}

class _AgentOverviewSubagentRowState extends State<AgentOverviewSubagentRow> {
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
                        color: kb.ink,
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
