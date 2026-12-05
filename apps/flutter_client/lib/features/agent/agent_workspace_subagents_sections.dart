// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_ui_kit.dart';

class AgentWorkspaceSubagentsContextDisclosure extends StatelessWidget {
  const AgentWorkspaceSubagentsContextDisclosure({
    super.key,
    required this.contextText,
    required this.expanded,
    required this.onToggle,
  });

  final String contextText;
  final bool expanded;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final chars = agentDelegatedFormatCount(contextText.characters.length);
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
          Semantics(
            button: true,
            expanded: expanded,
            child: InkWell(
              key: const ValueKey('agent-subagent-context-toggle'),
              onTap: onToggle,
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
                        '传入背景（context · $chars 字）',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: expanded,
            child: expanded
                ? Container(
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    constraints: const BoxConstraints(maxHeight: 220),
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(12),
                      child: Text(
                        contextText,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          height: 1.6,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  )
                : null,
          ),
        ],
      ),
    );
  }
}

class AgentWorkspaceSubagentsDiagnosticBanner extends StatelessWidget {
  const AgentWorkspaceSubagentsDiagnosticBanner({
    super.key,
    required this.task,
    required this.isFailed,
    required this.materialsCount,
    required this.errorDiagnostic,
    required this.expanded,
    required this.onToggleExpanded,
    required this.onRedelegate,
    required this.onAdjustAndRerun,
  });

  final Map<String, dynamic> task;
  final bool isFailed;
  final int materialsCount;
  final String errorDiagnostic;
  final bool expanded;
  final VoidCallback onToggleExpanded;
  final ValueChanged<Map<String, dynamic>>? onRedelegate;
  final ValueChanged<Map<String, dynamic>>? onAdjustAndRerun;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final errorCode = kbNonEmptyString(task['errorCode']) ?? '';
    final errorMessage = kbNonEmptyString(task['errorMessage']) ?? '';
    final fallbackBody = isFailed
        ? '子任务执行未完成，可查看下方执行轨迹后重新委派。'
        : '已停止该子任务，其余并行子任务与主任务不受影响。';
    final preservedNote = materialsCount > 0
        ? ' 前期读取的 $materialsCount 份材料已冻结保留，重跑可直接复用。'
        : '';
    final headline = agentDelegatedFailureHeadline(task);
    final hasTechDiag = errorDiagnostic.isNotEmpty || errorCode.isNotEmpty;

    return Container(
      key: const ValueKey('agent-subagent-diagnostic-banner'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isFailed ? kb.dangerTint : kb.well.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(
          color: isFailed ? kb.danger.withValues(alpha: 0.28) : kb.hairline,
          width: 0.5,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(
                  isFailed
                      ? (errorCode == 'timeout'
                            ? LucideIcons.clock
                            : LucideIcons.circleAlert)
                      : LucideIcons.ban,
                  size: 16,
                  color: isFailed ? kb.danger : kb.fgMuted,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      headline,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: isFailed ? kb.danger : kb.fg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${errorMessage.isNotEmpty ? errorMessage : fallbackBody}$preservedNote',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        height: 1.55,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (onRedelegate != null || onAdjustAndRerun != null) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (onRedelegate != null)
                  ShadButton(
                    key: const ValueKey('agent-subagent-redelegate-button'),
                    size: ShadButtonSize.sm,
                    onPressed: () => onRedelegate!(task),
                    child: const Text('带此目标重新委派'),
                  ),
                if (onAdjustAndRerun != null)
                  ShadButton.outline(
                    key: const ValueKey('agent-subagent-adjust-button'),
                    size: ShadButtonSize.sm,
                    onPressed: () => onAdjustAndRerun!(task),
                    child: const Text('调整要求后重跑'),
                  ),
              ],
            ),
          ],
          if (hasTechDiag) ...[
            const SizedBox(height: 10),
            Divider(
              height: 0.5,
              thickness: 0.5,
              color: isFailed ? kb.danger.withValues(alpha: 0.16) : kb.hairline,
            ),
            const SizedBox(height: 8),
            Semantics(
              button: true,
              expanded: expanded,
              child: InkWell(
                key: const ValueKey('agent-subagent-diagnostic-toggle'),
                borderRadius: BorderRadius.circular(6),
                onTap: onToggleExpanded,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      AnimatedRotation(
                        turns: expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 13,
                          color: isFailed
                              ? kb.danger.withValues(alpha: 0.85)
                              : kb.fgMuted,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          '技术诊断${errorCode.isNotEmpty ? ' · errorCode: $errorCode' : ''}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            color: isFailed
                                ? kb.danger.withValues(alpha: 0.85)
                                : kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            KbAnimatedDisclosure(
              expanded: expanded,
              child: expanded
                  ? Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: kb.readingSurfaceSolid,
                          borderRadius: kb.borderRadiusRibbon,
                          border: Border.all(color: kb.hairline, width: 0.5),
                        ),
                        child: Text(
                          errorDiagnostic.isNotEmpty
                              ? errorDiagnostic
                              : 'errorCode=$errorCode',
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            height: 1.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    )
                  : null,
            ),
          ],
        ],
      ),
    );
  }
}

class AgentWorkspaceSubagentsOutputSection extends StatelessWidget {
  const AgentWorkspaceSubagentsOutputSection({
    super.key,
    required this.outputText,
    required this.outputChars,
    required this.summaryTruncated,
    required this.outputTruncated,
    required this.compact,
  });

  final String outputText;
  final int? outputChars;
  final bool summaryTruncated;
  final bool outputTruncated;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final badgeLabel = [
      '完整正文${outputChars != null ? '（${agentDelegatedFormatCount(outputChars!)} 字）' : ''}',
      if (summaryTruncated) '摘要已回传主对话',
    ].join(' · ');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: KbStatusPill(
            label: badgeLabel,
            tone: KbStatusTone.neutral,
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
          ),
        ),
        if (outputTruncated) ...[
          const SizedBox(height: 8),
          const KbBanner(
            message: '完整产出超过 64KiB 展示上限，已按边界截断。',
            tone: KbStatusTone.warning,
            rounded: true,
            margin: EdgeInsets.zero,
          ),
        ],
        const SizedBox(height: 12),
        AgentMarkdownView(data: outputText, compact: compact),
      ],
    );
  }
}

class AgentWorkspaceSubagentsMaterialsSection extends StatelessWidget {
  const AgentWorkspaceSubagentsMaterialsSection({
    super.key,
    required this.materials,
    required this.preserved,
    required this.onOpenMaterial,
  });

  final List<Map<String, dynamic>> materials;
  final bool preserved;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${preserved ? '已保留的冻结材料' : '已冻结材料'} (${materials.length})',
          style: kb.uiTextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
            color: kb.fgMuted,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final material in materials)
              AgentWorkspaceSubagentsFrozenMaterialChip(
                key: ValueKey('agent-subagent-material-${material['id']}'),
                material: material,
                onTap: () => onOpenMaterial(material),
              ),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          '点击跳转至「文件」预览原文',
          style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
        ),
      ],
    );
  }
}

class AgentWorkspaceSubagentsFrozenMaterialChip extends StatefulWidget {
  const AgentWorkspaceSubagentsFrozenMaterialChip({
    super.key,
    required this.material,
    required this.onTap,
  });

  final Map<String, dynamic> material;
  final VoidCallback onTap;

  @override
  State<AgentWorkspaceSubagentsFrozenMaterialChip> createState() =>
      _AgentWorkspaceSubagentsFrozenMaterialChipState();
}

class _AgentWorkspaceSubagentsFrozenMaterialChipState
    extends State<AgentWorkspaceSubagentsFrozenMaterialChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = '${widget.material['title'] ?? '冻结材料'}'.trim();
    final revision = widget.material['revision'];
    final label = revision is int ? '$title r$revision' : title;

    return Semantics(
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: _hovered ? kb.hover : kb.glassSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusFull,
            side: BorderSide(
              color: _hovered ? kb.hairline : kb.rimFlat,
              width: 0.5,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: widget.onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.fileText, size: 13.5, color: kb.fgMuted),
                  const SizedBox(width: 6),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 200),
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
                  const SizedBox(width: 5),
                  Icon(LucideIcons.arrowUpRight, size: 12, color: kb.fgFaint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
