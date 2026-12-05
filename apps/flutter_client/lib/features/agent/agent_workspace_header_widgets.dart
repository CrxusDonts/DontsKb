// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_selection.dart';

class AgentWorkspaceProposalStatusPill extends StatelessWidget {
  const AgentWorkspaceProposalStatusPill({super.key, required this.status});

  final Object? status;

  @override
  Widget build(BuildContext context) {
    final meta = agentProposalStatusMeta(status);
    return KbStatusPill(
      label: meta.label,
      tone: meta.tone,
      showDot: status == 'pending',
    );
  }
}

class AgentWorkspaceHeaderSegmentedTabs extends StatelessWidget {
  const AgentWorkspaceHeaderSegmentedTabs({
    super.key,
    required this.tabs,
    required this.resolvedTab,
    required this.onSelectTab,
    this.hideInactiveCounts = false,
  });

  final List<({AgentWorkspaceTab tab, String label, int count})> tabs;
  final AgentWorkspaceTab resolvedTab;
  final ValueChanged<AgentWorkspaceTab> onSelectTab;
  final bool hideInactiveCounts;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selectedIndex = tabs.indexWhere((entry) => entry.tab == resolvedTab);
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: kb.borderRadiusFull,
      ),
      child: KbSlidingTrack(
        selectedIndex: selectedIndex,
        duration: KbMotion.segment,
        curve: KbMotion.curve,
        thumb: DecoratedBox(
          decoration: BoxDecoration(
            color: kb.segmentThumb,
            borderRadius: kb.borderRadiusFull,
            boxShadow: kb.shadowSegment,
          ),
        ),
        children: [
          for (final entry in tabs)
            _HeaderSegmentedTabItem(
              key: ValueKey('agent-canvas-tab-${entry.tab.name}'),
              label: entry.label,
              count:
                  entry.tab == AgentWorkspaceTab.subagents &&
                      (!hideInactiveCounts || entry.tab == resolvedTab)
                  ? entry.count
                  : 0,
              selected: entry.tab == resolvedTab,
              onTap: () => onSelectTab(entry.tab),
            ),
        ],
      ),
    );
  }
}

class _HeaderSegmentedTabItem extends StatefulWidget {
  const _HeaderSegmentedTabItem({
    super.key,
    required this.label,
    required this.count,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final int count;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_HeaderSegmentedTabItem> createState() =>
      _HeaderSegmentedTabItemState();
}

class _HeaderSegmentedTabItemState extends State<_HeaderSegmentedTabItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected
        ? kb.fg
        : _hovered
        ? kb.fg
        : kb.fgMuted;
    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
            decoration: BoxDecoration(
              color: !widget.selected && _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusFull,
            ),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.segmentOf(context),
              curve: KbMotion.curve,
              builder: (context, animatedColor, _) {
                final resolvedFg = animatedColor ?? fg;
                return Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      widget.label,
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: widget.selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                        color: resolvedFg,
                      ),
                    ),
                    if (widget.count > 0) ...[
                      const SizedBox(width: 3),
                      Text(
                        '(${widget.count})',
                        style: kb.monoTextStyle(
                          fontSize: 10.5,
                          color: widget.selected ? kb.fgMuted : kb.fgFaint,
                        ),
                      ),
                    ],
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class AgentWorkspaceSubagentBatchStrip extends StatelessWidget {
  const AgentWorkspaceSubagentBatchStrip({
    super.key,
    required this.tasks,
    required this.activeId,
    required this.onSelect,
    this.onLocateTask,
  });

  final List<Map<String, dynamic>> tasks;
  final String? activeId;
  final ValueChanged<String> onSelect;
  final VoidCallback? onLocateTask;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.35),
        border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (var i = 0; i < tasks.length; i++) ...[
                    if (i > 0) const SizedBox(width: 6),
                    _SubagentBatchChip(
                      key: ValueKey('agent-subagent-chip-${tasks[i]['id']}'),
                      index: i + 1,
                      task: tasks[i],
                      selected: tasks[i]['id'] == activeId,
                      onTap: () => onSelect('${tasks[i]['id']}'),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (onLocateTask != null) ...[
            const SizedBox(width: 8),
            ShadButton.ghost(
              key: const ValueKey('agent-subagent-locate-button'),
              size: ShadButtonSize.sm,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              onPressed: onLocateTask,
              leading: Icon(
                LucideIcons.locateFixed,
                size: 13,
                color: kb.fgMuted,
              ),
              child: Text(
                '定位到对话',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _SubagentBatchChip extends StatefulWidget {
  const _SubagentBatchChip({
    super.key,
    required this.index,
    required this.task,
    required this.selected,
    required this.onTap,
  });

  final int index;
  final Map<String, dynamic> task;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_SubagentBatchChip> createState() => _SubagentBatchChipState();
}

class _SubagentBatchChipState extends State<_SubagentBatchChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final status = widget.task['status'];
    final failed = status == 'failed';
    final role = agentDelegatedRoleLabel(widget.task);
    final bg = widget.selected
        ? (failed ? kb.dangerTint : kb.segmentThumb)
        : _hovered
        ? kb.hover
        : Colors.transparent;
    final borderColor = widget.selected
        ? (failed ? kb.danger.withValues(alpha: 0.4) : kb.rimFlat)
        : Colors.transparent;
    final fg = widget.selected ? (failed ? kb.danger : kb.fg) : kb.fgMuted;

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusFull,
              border: Border.all(color: borderColor, width: 0.5),
              boxShadow: widget.selected && !failed ? kb.shadowSegment : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '${widget.index}',
                  style: kb.monoTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: widget.selected && failed ? kb.danger : kb.fgFaint,
                  ),
                ),
                const SizedBox(width: 4),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 112),
                  child: Text(
                    role,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: fg,
                    ),
                  ),
                ),
                const SizedBox(width: 5),
                AgentWorkspaceSubagentStatusIcon(status: status),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class AgentWorkspaceSubagentStatusIcon extends StatelessWidget {
  const AgentWorkspaceSubagentStatusIcon({super.key, required this.status});

  final Object? status;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return switch (status) {
      'running' => KbBreathingDot(color: kb.amber, size: 6, breathing: true),
      'succeeded' => Icon(LucideIcons.check, size: 12, color: kb.success),
      'failed' => Icon(LucideIcons.x, size: 12, color: kb.danger),
      'cancelled' => Icon(LucideIcons.ban, size: 11, color: kb.fgFaint),
      _ => Icon(LucideIcons.circle, size: 8, color: kb.fgFaint),
    };
  }
}
