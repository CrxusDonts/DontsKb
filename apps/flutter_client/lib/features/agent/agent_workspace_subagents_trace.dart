// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_workspace_subagents_step_card.dart';

class AgentWorkspaceSubagentsTraceSection extends StatelessWidget {
  const AgentWorkspaceSubagentsTraceSection({
    super.key,
    required this.steps,
    required this.materials,
    required this.expanded,
    required this.collapsedCompactStyle,
    required this.updating,
    required this.onToggleExpanded,
    required this.onOpenMaterial,
  });

  final List<Map<String, dynamic>> steps;
  final List<Map<String, dynamic>> materials;
  final bool expanded;
  final bool collapsedCompactStyle;
  final bool updating;
  final VoidCallback onToggleExpanded;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final header = collapsedCompactStyle
        ? Container(
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.45),
              borderRadius: kb.borderRadiusFull,
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: Semantics(
              button: true,
              expanded: expanded,
              child: InkWell(
                key: const ValueKey('agent-subagent-trace-toggle'),
                borderRadius: kb.borderRadiusFull,
                onTap: onToggleExpanded,
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 9,
                  ),
                  child: Row(
                    children: [
                      AnimatedRotation(
                        turns: expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 14,
                          color: kb.fgMuted,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '查看执行轨迹（${steps.length} 步）',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                      if (updating) KbSpinner(size: 12, color: kb.fgFaint),
                    ],
                  ),
                ),
              ),
            ),
          )
        : Semantics(
            button: true,
            expanded: expanded,
            child: InkWell(
              key: const ValueKey('agent-subagent-trace-toggle'),
              borderRadius: kb.borderRadiusMenuItem,
              onTap: onToggleExpanded,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Text(
                      '执行轨迹',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 6),
                    if (updating) KbSpinner(size: 11, color: kb.fgFaint),
                    const Spacer(),
                    Text(
                      '${steps.length} 个步骤',
                      style: kb.monoTextStyle(
                        fontSize: 11.5,
                        color: kb.fgFaint,
                      ),
                    ),
                    const SizedBox(width: 4),
                    AnimatedRotation(
                      turns: expanded ? 0.5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        header,
        KbAnimatedDisclosure(
          expanded: expanded,
          child: expanded
              ? Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: steps.isEmpty
                      ? Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: kb.well.withValues(alpha: 0.45),
                            borderRadius: kb.borderRadiusRibbon,
                            border: Border.all(color: kb.hairline, width: 0.5),
                          ),
                          child: Text(
                            '暂无已记录的执行步骤。',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          ),
                        )
                      : Container(
                          margin: const EdgeInsets.only(left: 4),
                          padding: const EdgeInsets.only(left: 12),
                          decoration: BoxDecoration(
                            border: Border(
                              left: BorderSide(color: kb.hairline, width: 0.5),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              for (var i = 0; i < steps.length; i++) ...[
                                if (i > 0) const SizedBox(height: 8),
                                AgentWorkspaceSubagentsStepCard(
                                  key: ValueKey(
                                    'agent-subagent-step-${steps[i]['id'] ?? steps[i]['stepNo']}',
                                  ),
                                  step: steps[i],
                                  materials: materials,
                                  onOpenMaterial: onOpenMaterial,
                                ),
                              ],
                            ],
                          ),
                        ),
                )
              : null,
        ),
      ],
    );
  }
}
