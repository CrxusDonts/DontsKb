// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';

class AgentThreadWorkRefIndex {
  AgentThreadWorkRefIndex({
    required this.visibleRefs,
    required this.outputs,
    required this.materials,
    required this.proposals,
    required this.taskGoals,
  });

  factory AgentThreadWorkRefIndex.fromSnapshot(AgentSnapshot snapshot) {
    final visibleRefs = <String, ({String title, String? versionLabel})>{};
    for (final summary in snapshot.visibleRefs) {
      final key = agentWorkRefKey(agentMap(summary['ref']));
      if (key == null) continue;
      final title = '${summary['title'] ?? ''}'.trim();
      if (title.isNotEmpty) {
        visibleRefs.putIfAbsent(
          key,
          () =>
              (title: title, versionLabel: summary['versionLabel'] as String?),
        );
      }
    }

    final outputs = <(Object?, Object?, Object?), String>{};
    final materials = <Object?, ({String title, String? versionLabel})>{};
    final proposals = <Object?, String>{};
    final taskGoals = <Object?, String>{};

    for (final task in snapshot.tasks) {
      if (isAgentTaskHiddenInLineage(task)) continue;
      final taskId = task['id'];
      if (taskId != null) {
        final goal = '${task['goal'] ?? ''}'.trim();
        if (goal.isNotEmpty) taskGoals.putIfAbsent(taskId, () => goal);
      }
      for (final output in agentList(task['workspaceOutputs'])) {
        final name = '${output['fileName'] ?? ''}'.trim();
        if (name.isNotEmpty) {
          outputs.putIfAbsent((
            taskId,
            output['id'],
            output['version'] ?? 1,
          ), () => name);
        }
      }
      for (final material in agentList(task['materials'])) {
        final id = material['id'];
        final title = '${material['title'] ?? ''}'.trim();
        if (id != null && title.isNotEmpty) {
          final rev = material['revision'] is int
              ? 'r${material['revision']}'
              : null;
          materials.putIfAbsent(id, () => (title: title, versionLabel: rev));
        }
      }
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        final summary = '${proposal['summary'] ?? ''}'.trim();
        if (id != null && summary.isNotEmpty) {
          proposals.putIfAbsent(id, () => summary);
        }
      }
    }

    return AgentThreadWorkRefIndex(
      visibleRefs: visibleRefs,
      outputs: outputs,
      materials: materials,
      proposals: proposals,
      taskGoals: taskGoals,
    );
  }

  final Map<String, ({String title, String? versionLabel})> visibleRefs;
  final Map<(Object?, Object?, Object?), String> outputs;
  final Map<Object?, ({String title, String? versionLabel})> materials;
  final Map<Object?, String> proposals;
  final Map<Object?, String> taskGoals;

  ({String title, String? versionLabel}) describe(Map<String, dynamic> ref) {
    final type = ref['refType'];
    final version = switch (type) {
      'output' when ref['version'] is int => 'v${ref['version']}',
      'document' || 'capture'
          when ref['revision'] is int && (ref['revision'] as int) > 0 =>
        'r${ref['revision']}',
      _ => null,
    };
    final key = agentWorkRefKey(ref);
    if (key != null) {
      if (visibleRefs[key] case final summary?) {
        return (
          title: summary.title,
          versionLabel: summary.versionLabel ?? version,
        );
      }
    }
    if (type == 'output') {
      final name =
          outputs[(ref['sourceTaskId'], ref['outputId'], ref['version'])];
      if (name != null) return (title: name, versionLabel: version);
      final path = ref['relativePath'];
      if (path is String && path.isNotEmpty) {
        return (title: path.split('/').last, versionLabel: version);
      }
      return (title: '产物文件', versionLabel: version);
    }
    if (type == 'material') {
      if (materials[ref['materialId']] case final material?) {
        return material;
      }
      return (title: '参考材料', versionLabel: null);
    }
    if (type == 'proposal') {
      if (proposals[ref['proposalId']] case final summary?) {
        return (title: summary, versionLabel: null);
      }
      return (title: '待确认提案', versionLabel: null);
    }
    if (type == 'document') {
      return (title: '知识库文章', versionLabel: version);
    }
    if (type == 'capture') {
      return (title: '收集卡片', versionLabel: version);
    }
    if (type == 'task') {
      if (taskGoals[ref['taskId']] case final goal?) {
        final preview = goal.length > 24 ? '${goal.substring(0, 24)}…' : goal;
        return (title: preview, versionLabel: 'r${ref['goalRevision'] ?? 1}');
      }
      return (title: '关联任务', versionLabel: null);
    }
    return (title: '引用对象', versionLabel: null);
  }
}

class AgentThreadCompactionDivider extends StatefulWidget {
  const AgentThreadCompactionDivider({
    super.key,
    required this.entryId,
    required this.summary,
    this.compactedTurns,
    this.sourceChars,
    this.summaryChars,
    this.instruction,
  });

  final String entryId;
  final String summary;
  final int? compactedTurns;
  final int? sourceChars;
  final int? summaryChars;
  final String? instruction;

  @override
  State<AgentThreadCompactionDivider> createState() =>
      _AgentThreadCompactionDividerState();
}

class _AgentThreadCompactionDividerState
    extends State<AgentThreadCompactionDivider> {
  bool _expanded = false;
  bool _hovered = false;

  void _toggle() {
    const AgentTimelineRead().dispatch(context);
    setState(() => _expanded = !_expanded);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final turns = widget.compactedTurns;
    final heading = turns != null && turns > 0
        ? '已压缩较早上下文（涵盖 $turns 轮）'
        : '已压缩较早上下文';
    final action = _expanded ? '收起摘要' : '查看摘要';
    final label = '$heading · $action';
    final trimmedSummary = widget.summary.trim();
    final sourceChars = widget.sourceChars;
    final summaryChars = widget.summaryChars;

    final pill = Semantics(
      button: true,
      expanded: _expanded,
      label: label,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: _hovered || _expanded ? kb.well : kb.glassSolid,
          shape: StadiumBorder(side: BorderSide(color: kb.rimFlat, width: 0.5)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            key: ValueKey('agent-compaction-summary-toggle-${widget.entryId}'),
            onTap: _toggle,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(LucideIcons.minimize2, size: 12, color: kb.fgMuted),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  AnimatedRotation(
                    turns: _expanded ? 0.5 : 0,
                    duration: KbMotion.fastOf(context),
                    child: Icon(
                      LucideIcons.chevronDown,
                      size: 13,
                      color: kb.fgFaint,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        LayoutBuilder(
          builder: (context, constraints) {
            final maxPillWidth = (constraints.maxWidth - 48).clamp(
              120.0,
              constraints.maxWidth,
            );
            return Row(
              children: <Widget>[
                Expanded(child: Container(height: 0.5, color: kb.hairline)),
                const SizedBox(width: 10),
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: maxPillWidth),
                  child: pill,
                ),
                const SizedBox(width: 10),
                Expanded(child: Container(height: 0.5, color: kb.hairline)),
              ],
            );
          },
        ),
        if (_expanded) ...<Widget>[
          const SizedBox(height: 10),
          Container(
            key: ValueKey('agent-compaction-summary-body-${widget.entryId}'),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kb.readingSurfaceSolid,
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.rimFlat, width: 0.5),
              boxShadow: kb.shadowGlass,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.instruction case final focus?)
                  Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: kb.borderRadiusRibbon,
                    ),
                    child: Text(
                      '保留重点：$focus',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                if (trimmedSummary.isNotEmpty)
                  AgentMarkdownView(data: trimmedSummary, compact: true)
                else
                  Text(
                    '暂无交接摘要内容。',
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
                  ),
                if (sourceChars != null &&
                    sourceChars > 0 &&
                    summaryChars != null &&
                    summaryChars > 0) ...<Widget>[
                  const SizedBox(height: 10),
                  Text(
                    '原文 $sourceChars 字 → 摘要 $summaryChars 字',
                    style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}
