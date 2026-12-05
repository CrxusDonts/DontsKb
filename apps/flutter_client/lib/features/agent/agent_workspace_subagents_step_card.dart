// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_details.dart';

class AgentWorkspaceSubagentsStepCard extends StatefulWidget {
  const AgentWorkspaceSubagentsStepCard({
    super.key,
    required this.step,
    required this.materials,
    required this.onOpenMaterial,
  });

  final Map<String, dynamic> step;
  final List<Map<String, dynamic>> materials;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;

  @override
  State<AgentWorkspaceSubagentsStepCard> createState() =>
      _AgentWorkspaceSubagentsStepCardState();
}

class _AgentWorkspaceSubagentsStepCardState
    extends State<AgentWorkspaceSubagentsStepCard> {
  late bool _expanded = _defaultExpanded(widget.step);

  static bool _defaultExpanded(Map<String, dynamic> step) {
    final kind = step['kind'];
    final status = step['status'];
    if (kind == 'error') return true;
    if (kind == 'thinking') return status == 'running';
    return status == 'failed' || status == 'cancelled' || status == 'running';
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceSubagentsStepCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.step['status'] != widget.step['status'] &&
        (widget.step['status'] == 'failed' || widget.step['kind'] == 'error')) {
      _expanded = true;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final step = widget.step;
    final kind = '${step['kind'] ?? 'tool_call'}';
    final status = '${step['status'] ?? 'completed'}';
    final title = '${step['title'] ?? '执行步骤'}'.trim();
    final detailSummary = kbNonEmptyString(step['detailSummary']) ?? '';
    final inputJson = kbNonEmptyString(step['inputJson']) ?? '';
    final outputPreview = kbNonEmptyString(step['outputPreview']) ?? '';
    final materialId = kbNonEmptyString(step['materialId']) ?? '';
    final durationMs = step['durationMs'];
    final durationLabel = durationMs is int && durationMs >= 0
        ? agentStepDuration(durationMs)
        : null;

    if (kind == 'thinking') {
      final body = detailSummary.isNotEmpty
          ? detailSummary
          : (outputPreview.isNotEmpty ? outputPreview : title);
      final hasBody = body.isNotEmpty && body != title;
      return Container(
        decoration: BoxDecoration(
          color: kb.well.withValues(alpha: 0.45),
          borderRadius: kb.borderRadiusTile,
          border: Border.all(color: kb.hairline, width: 0.5),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            InkWell(
              onTap: hasBody
                  ? () => setState(() => _expanded = !_expanded)
                  : null,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                child: Row(
                  children: [
                    if (status == 'running') ...[
                      KbSpinner(size: 12, color: kb.amber),
                      const SizedBox(width: 6),
                    ] else ...[
                      AnimatedRotation(
                        turns: _expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 13,
                          color: kb.fgFaint,
                        ),
                      ),
                      const SizedBox(width: 4),
                    ],
                    Expanded(
                      child: Text(
                        title.isEmpty ? '思考摘要' : title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    if (durationLabel != null) ...[
                      const SizedBox(width: 8),
                      Text(
                        durationLabel,
                        style: kb.monoTextStyle(
                          fontSize: 11.5,
                          color: kb.fgFaint,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            KbAnimatedDisclosure(
              expanded: _expanded && hasBody,
              child: _expanded && hasBody
                  ? Container(
                      decoration: BoxDecoration(
                        color: kb.readingSurfaceSolid,
                        border: Border(
                          top: BorderSide(color: kb.hairline, width: 0.5),
                        ),
                      ),
                      padding: const EdgeInsets.all(10),
                      child: Text(
                        body,
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          height: 1.55,
                          color: kb.fgMuted,
                        ),
                      ),
                    )
                  : null,
            ),
          ],
        ),
      );
    }

    if (kind == 'error') {
      return Container(
        decoration: BoxDecoration(
          color: kb.readingSurfaceSolid,
          borderRadius: kb.borderRadiusTile,
          border: Border.all(
            color: kb.danger.withValues(alpha: 0.35),
            width: 0.5,
          ),
        ),
        padding: const EdgeInsets.all(11),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(LucideIcons.x, size: 14, color: kb.danger),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    title.isEmpty ? '执行异常' : title,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ),
                if (durationLabel != null) ...[
                  const SizedBox(width: 8),
                  Text(
                    durationLabel,
                    style: kb.monoTextStyle(fontSize: 11.5, color: kb.danger),
                  ),
                ],
              ],
            ),
            if (detailSummary.isNotEmpty || outputPreview.isNotEmpty) ...[
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.only(left: 10),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(
                      color: kb.danger.withValues(alpha: 0.35),
                      width: 1.5,
                    ),
                  ),
                ),
                child: Text(
                  detailSummary.isNotEmpty ? detailSummary : outputPreview,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    }

    final isFailed = status == 'failed';
    final isRunning = status == 'running';
    final matchedMaterial = materialId.isNotEmpty
        ? widget.materials
                  .where((item) => item['id'] == materialId)
                  .firstOrNull ??
              <String, dynamic>{
                'id': materialId,
                'title': detailSummary.isNotEmpty ? detailSummary : '冻结材料',
                'revision': 1,
              }
        : null;
    final hasDetails =
        inputJson.isNotEmpty ||
        outputPreview.isNotEmpty ||
        matchedMaterial != null;

    return Material(
      color: kb.glassSolid,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusTile,
        side: BorderSide(
          color: isFailed ? kb.danger.withValues(alpha: 0.35) : kb.rimFlat,
          width: 0.5,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            onTap: hasDetails
                ? () => setState(() => _expanded = !_expanded)
                : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              child: Row(
                children: [
                  SizedBox.square(
                    dimension: 15,
                    child: Center(
                      child: isRunning
                          ? KbSpinner(size: 12, color: kb.amber)
                          : isFailed
                          ? Icon(LucideIcons.x, size: 14, color: kb.danger)
                          : status == 'cancelled'
                          ? Icon(LucideIcons.ban, size: 13, color: kb.fgFaint)
                          : Icon(
                              LucideIcons.check,
                              size: 14,
                              color: kb.success,
                            ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: title,
                            style: kb.monoTextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                          if (detailSummary.isNotEmpty) ...[
                            TextSpan(
                              text: '  $detailSummary',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                color: kb.fgMuted,
                              ),
                            ),
                          ],
                        ],
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (durationLabel != null) ...[
                    const SizedBox(width: 8),
                    Text(
                      durationLabel,
                      style: kb.monoTextStyle(
                        fontSize: 11.5,
                        color: isFailed ? kb.danger : kb.fgMuted,
                      ),
                    ),
                  ],
                  if (hasDetails) ...[
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _expanded ? 0.5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _expanded && hasDetails,
            child: _expanded && hasDetails
                ? Container(
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.35),
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    padding: const EdgeInsets.all(11),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (inputJson.isNotEmpty || outputPreview.isNotEmpty)
                          AgentExecutionDetailView(
                            tool: title,
                            failed: isFailed,
                            detail: <String, dynamic>{
                              'input': inputJson,
                              'output': outputPreview,
                            },
                            workspacePath: null,
                            onOpenFile: (_) {},
                          ),
                        if (matchedMaterial != null) ...[
                          if (inputJson.isNotEmpty || outputPreview.isNotEmpty)
                            const SizedBox(height: 8),
                          Align(
                            alignment: Alignment.centerRight,
                            child: ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: () =>
                                  widget.onOpenMaterial(matchedMaterial),
                              leading: Icon(
                                LucideIcons.fileText,
                                size: 13,
                                color: kb.amber,
                              ),
                              trailing: Icon(
                                LucideIcons.arrowUpRight,
                                size: 12,
                                color: kb.fgMuted,
                              ),
                              child: const Text('预览冻结材料'),
                            ),
                          ),
                        ],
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
