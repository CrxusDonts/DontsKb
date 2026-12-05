// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_rail.dart';
import 'agent_execution_step.dart';
import 'agent_execution_tool_meta.dart';
import 'agent_timeline_read.dart';

export 'agent_execution_rail.dart'
    show
        AgentExecutionBatchEntry,
        AgentExecutionSingleEntry,
        AgentExecutionTimelineEntry,
        agentBatchableReadTools,
        groupAgentExecutionItems;
export 'agent_execution_step.dart';
export 'agent_execution_tool_meta.dart';

/// Collapsed batch row on the vertical rail for 2+ consecutive completed
/// read-only calls of the same tool (e.g. `读取文章 · 9 次`).
class AgentExecutionBatchStep extends StatefulWidget {
  const AgentExecutionBatchStep({
    super.key,
    required this.api,
    required this.batch,
    required this.taskId,
    required this.historyVersion,
    required this.onOpenFile,
    this.isFirst = true,
    this.isLast = true,
  });

  final ApiClient api;
  final AgentExecutionBatchEntry batch;
  final String taskId;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;
  final bool isFirst;
  final bool isLast;

  @override
  State<AgentExecutionBatchStep> createState() =>
      _AgentExecutionBatchStepState();
}

class _AgentExecutionBatchStepState extends State<AgentExecutionBatchStep> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final batch = widget.batch;
    final firstItem = batch.items.first;
    final label =
        '${agentExecutionItemLabel(firstItem)} · ${batch.items.length} 次';
    final totalMs = batch.totalDurationMillis;

    return AgentExecutionRailFrame(
      marker: buildAgentToolStatusMarker(kb, 'completed', failed: false),
      isFirst: widget.isFirst,
      isLast: widget.isLast,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            button: true,
            expanded: _open,
            label: '$label · 已完成',
            child: InkWell(
              key: ValueKey('agent-tool-batch-trigger-${batch.keyId}'),
              borderRadius: BorderRadius.circular(6),
              onTap: () {
                const AgentTimelineRead().dispatch(context);
                setState(() => _open = !_open);
              },
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: compact ? 8 : 5,
                ),
                alignment: Alignment.centerLeft,
                child: Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    if (!_open) ...<Widget>[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1.5,
                        ),
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '已折叠',
                          style: kb.uiTextStyle(
                            fontSize: 10.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    const Spacer(),
                    if (totalMs != null) ...<Widget>[
                      const SizedBox(width: 8),
                      Text(
                        agentStepDuration(totalMs),
                        style: kb
                            .monoTextStyle(fontSize: 11, color: kb.fgFaint)
                            .copyWith(
                              fontFeatures: const <FontFeature>[
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ],
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _open ? .5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 13.5,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _open,
            child: _open
                ? Container(
                    margin: const EdgeInsets.only(left: 6, top: 2, bottom: 6),
                    padding: const EdgeInsets.only(left: 10),
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        for (final (index, item) in batch.items.indexed)
                          AgentExecutionStep(
                            key: ValueKey(
                              'agent-execution-subitem-${item['id']}',
                            ),
                            api: widget.api,
                            item: item,
                            taskId: widget.taskId,
                            historyVersion: widget.historyVersion,
                            onOpenFile: widget.onOpenFile,
                            nested: true,
                            nestedIndex: index,
                          ),
                      ],
                    ),
                  )
                : null,
          ),
        ],
      ),
    );
  }
}
