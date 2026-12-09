// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_compaction_status.dart';
import 'agent_execution_rail.dart';
import 'agent_execution_tool_meta.dart';
import 'agent_timeline_read.dart';

class AgentExecutionStep extends StatefulWidget {
  const AgentExecutionStep({
    super.key,
    required this.api,
    required this.item,
    required this.taskId,
    required this.historyVersion,
    required this.onOpenFile,
    this.isFirst = true,
    this.isLast = true,
    this.nested = false,
    this.nestedIndex,
  });

  final ApiClient api;
  final Map<String, dynamic> item;
  final String taskId;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;
  final bool isFirst;
  final bool isLast;
  final bool nested;
  final int? nestedIndex;

  @override
  State<AgentExecutionStep> createState() => _AgentExecutionStepState();
}

class _AgentExecutionStepState extends State<AgentExecutionStep> {
  late bool _open = agentExecutionItemFailed(widget.item);

  @override
  void didUpdateWidget(AgentExecutionStep oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!agentExecutionItemFailed(oldWidget.item) &&
        agentExecutionItemFailed(widget.item)) {
      _open = true;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final item = widget.item;
    final tool = item['kind'] == 'tool';
    final compaction = isAgentCompactionExecutionItem(item);
    final status = item['status'];
    final path = tool ? agentExecutionFilePath(item) : null;
    final preview = item['preview'] as String? ?? '';
    final cleanPreview = cleanAgentExecutionPreview(preview);
    final result = item['outputPreview'] as String? ?? '';
    final error = item['errorCode'] as String?;

    void toggle() {
      const AgentTimelineRead().dispatch(context);
      setState(() => _open = !_open);
    }

    final detailKey = ValueKey((
      item['id'],
      item['revision'],
      widget.historyVersion,
    ));

    if (compaction) {
      final isRunning = status == 'running';
      final metric = preview.trim();
      final titleText = isRunning ? '正在自动压缩上下文…' : '已自动压缩较早上下文';
      final body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            button: !isRunning,
            expanded: !isRunning && _open,
            label: metric.isEmpty ? titleText : '$titleText · $metric',
            child: InkWell(
              key: ValueKey('agent-compaction-trigger-${item['id']}'),
              borderRadius: BorderRadius.circular(6),
              onTap: isRunning ? null : toggle,
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: compact ? 8 : 5,
                ),
                alignment: Alignment.centerLeft,
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 6,
                        runSpacing: 2,
                        children: <Widget>[
                          Text(
                            titleText,
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fgMuted,
                            ),
                          ),
                          if (metric.isNotEmpty)
                            Text(
                              metric,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgFaint,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (!isRunning) ...<Widget>[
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
                  ],
                ),
              ),
            ),
          ),
          if (!isRunning)
            KbAnimatedDisclosure(
              expanded: _open,
              child: _open
                  ? Container(
                      margin: const EdgeInsets.only(top: 4, bottom: 6),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: kb.readingSurfaceSolid,
                        borderRadius: kb.borderRadiusTile,
                        border: Border.all(color: kb.rimFlat, width: 0.5),
                        boxShadow: kb.shadowGlass,
                      ),
                      child: AgentExecutionDetailLoader(
                        key: detailKey,
                        api: widget.api,
                        taskId: widget.taskId,
                        item: item,
                        onOpenFile: widget.onOpenFile,
                      ),
                    )
                  : null,
            ),
        ],
      );
      return AgentExecutionRailFrame(
        marker: isRunning
            ? SizedBox.square(
                dimension: 14,
                child: Center(
                  child: KbSpinner(
                    size: 11,
                    color: kb.amber,
                    label: '正在自动压缩上下文',
                  ),
                ),
              )
            : Container(
                width: 14,
                height: 14,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: kb.subtle,
                  border: Border.all(color: kb.line),
                ),
                child: Icon(
                  LucideIcons.minimize2,
                  size: 8.5,
                  color: kb.fgMuted,
                ),
              ),
        isFirst: widget.isFirst,
        isLast: widget.isLast,
        child: body,
      );
    }

    if (!tool) {
      return AgentExecutionRailFrame(
        marker: Container(
          width: 6,
          height: 6,
          decoration: BoxDecoration(shape: BoxShape.circle, color: kb.fgFaint),
        ),
        isFirst: widget.isFirst,
        isLast: widget.isLast,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (_open)
                AgentExecutionDetailLoader(
                  key: detailKey,
                  api: widget.api,
                  taskId: widget.taskId,
                  item: item,
                  onOpenFile: widget.onOpenFile,
                )
              else
                Text(
                  preview,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
              if (preview.length >= 500)
                TextButton(
                  onPressed: toggle,
                  child: Text(_open ? '收起说明' : '展开说明'),
                ),
            ],
          ),
        ),
      );
    }

    final failed = agentExecutionItemFailed(item);
    final humanLabel = agentExecutionItemLabel(item);
    final nestedPrimary = cleanPreview.isNotEmpty
        ? cleanPreview
        : widget.nestedIndex != null
        ? '$humanLabel #${widget.nestedIndex! + 1}'
        : humanLabel;

    final rowContent = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Semantics(
          button: true,
          expanded: _open,
          label: [
            humanLabel,
            agentExecutionStatusLabel(status),
            ?path,
          ].join(' · '),
          child: InkWell(
            key: ValueKey('agent-tool-trigger-${item['id']}'),
            borderRadius: BorderRadius.circular(6),
            onTap: toggle,
            child: Container(
              constraints: BoxConstraints(minHeight: compact ? 44 : 0),
              padding: EdgeInsets.symmetric(
                horizontal: 6,
                vertical: compact ? 8 : (widget.nested ? 4 : 5),
              ),
              alignment: Alignment.centerLeft,
              child: Row(
                children: <Widget>[
                  if (widget.nested)
                    Expanded(
                      child: Text(
                        nestedPrimary,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    )
                  else ...<Widget>[
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 164),
                      child: Text(
                        humanLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: failed ? kb.danger : kb.fg,
                        ),
                      ),
                    ),
                    if (cleanPreview.isNotEmpty) ...<Widget>[
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          cleanPreview,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgFaint,
                          ),
                        ),
                      ),
                    ] else
                      const Spacer(),
                  ],
                  if (item['durationMillis'] case final int ms
                      when ms >= 0 && status != 'running') ...<Widget>[
                    const SizedBox(width: 8),
                    Text(
                      agentStepDuration(ms),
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
                  margin: const EdgeInsets.only(top: 4, bottom: 6),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: kb.readingSurfaceSolid,
                    borderRadius: kb.borderRadiusTile,
                    border: Border.all(
                      color: failed
                          ? kb.danger.withValues(alpha: .35)
                          : kb.rimFlat,
                      width: 0.5,
                    ),
                    boxShadow: kb.shadowGlass,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      if (path != null)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton(
                            onPressed: () => widget.onOpenFile(path),
                            child: Text(
                              path,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      AgentExecutionDetailLoader(
                        key: detailKey,
                        api: widget.api,
                        taskId: widget.taskId,
                        item: item,
                        onOpenFile: widget.onOpenFile,
                        fallbackError: failed
                            ? [
                                if (result.isNotEmpty) result,
                                ?error,
                              ].join(' · ')
                            : null,
                      ),
                    ],
                  ),
                )
              : null,
        ),
      ],
    );

    if (widget.nested) return rowContent;

    return AgentExecutionRailFrame(
      marker: buildAgentToolStatusMarker(kb, status, failed: failed),
      isFirst: widget.isFirst,
      isLast: widget.isLast,
      child: rowContent,
    );
  }
}
