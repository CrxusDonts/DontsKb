// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_proposal_review_helpers.dart';
import 'agent_task_proposal_summary.dart';

class AgentProposalReviewStandaloneHeader extends StatelessWidget {
  const AgentProposalReviewStandaloneHeader({
    super.key,
    required this.proposal,
    required this.detail,
    required this.create,
    required this.edit,
    required this.mcpAction,
    required this.versionLabel,
    required this.diffStats,
    required this.onClose,
  });

  final Map<String, dynamic> proposal;
  final Map<String, dynamic>? detail;
  final bool create;
  final bool edit;
  final bool mcpAction;
  final String? versionLabel;
  final ({int added, int removed})? diffStats;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 10, 8),
      child: Row(
        children: <Widget>[
          Icon(
            create || edit ? LucideIcons.fileDiff : LucideIcons.shieldCheck,
            size: 16,
            color: kb.primary,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Row(
              children: <Widget>[
                Flexible(
                  child: Text(
                    mcpAction
                        ? agentServiceActionTitle(detail) ??
                              '${proposal['summary'] ?? '外部服务操作'}'
                        : '${detail?['afterTitle'] ?? proposal['summary'] ?? '提案'}',
                    style: kb.uiTextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (versionLabel != null) ...<Widget>[
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: kb.borderRadiusFull,
                    ),
                    child: Text(
                      versionLabel!,
                      style: kb.monoTextStyle(
                        fontSize: 11,
                        height: 1.2,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                ],
                if (diffStats != null && diffStats!.added > 0) ...<Widget>[
                  const SizedBox(width: 6),
                  KbDiffStatPill(
                    label: '+${diffStats!.added}',
                    added: true,
                    horizontalPadding: 5.5,
                  ),
                ],
                if (diffStats != null && diffStats!.removed > 0) ...<Widget>[
                  const SizedBox(width: 4),
                  KbDiffStatPill(
                    label: '-${diffStats!.removed}',
                    added: false,
                    horizontalPadding: 5.5,
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: onClose,
            child: const Text('关闭'),
          ),
        ],
      ),
    );
  }
}

class AgentProposalReviewInlineViewBar extends StatelessWidget {
  const AgentProposalReviewInlineViewBar({
    super.key,
    required this.section,
    required this.diagram,
    required this.diffStats,
    required this.onChanged,
  });

  final AgentProposalReviewSection section;
  final String? diagram;
  final ({int added, int removed})? diffStats;
  final ValueChanged<AgentProposalReviewSection> onChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.35),
        border: Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      child: Row(
        children: [
          KbSegmentedControl<AgentProposalReviewSection>(
            value: section,
            compact: true,
            selectedFontWeight: FontWeight.w600,
            onChanged: onChanged,
            options: diagram != null
                ? const [
                    KbSegmentedOption(
                      value: AgentProposalReviewSection.preview,
                      label: '修改后',
                    ),
                    KbSegmentedOption(
                      value: AgentProposalReviewSection.difference,
                      label: '原图',
                    ),
                  ]
                : const [
                    KbSegmentedOption(
                      value: AgentProposalReviewSection.preview,
                      label: '全文预览',
                    ),
                    KbSegmentedOption(
                      value: AgentProposalReviewSection.difference,
                      label: '差异对比',
                    ),
                  ],
          ),
          const Spacer(),
          if (diffStats != null && diffStats!.added > 0)
            KbDiffStatPill(
              label: '+${diffStats!.added}',
              added: true,
              horizontalPadding: 5.5,
            ),
          if (diffStats != null && diffStats!.removed > 0) ...[
            const SizedBox(width: 4),
            KbDiffStatPill(
              label: '-${diffStats!.removed}',
              added: false,
              horizontalPadding: 5.5,
            ),
          ],
        ],
      ),
    );
  }
}

class AgentProposalReviewDetailPlaceholder extends StatelessWidget {
  const AgentProposalReviewDetailPlaceholder({
    super.key,
    required this.reading,
    required this.hasError,
    required this.busy,
    required this.onRetry,
  });

  final bool reading;
  final bool hasError;
  final bool busy;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (!reading) {
      return Center(
        child: KbEmptyState(
          icon: LucideIcons.fileDiff,
          title: '暂无提案内容',
          action: hasError
              ? ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: busy ? null : onRetry,
                  child: const Text('重新读取'),
                )
              : null,
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.all(20),
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              height: 22,
              width: 220,
              decoration: BoxDecoration(
                color: kb.line,
                borderRadius: kb.borderRadiusMenuItem,
              ),
            ),
            const SizedBox(height: 16),
            for (final width in const [
              double.infinity,
              double.infinity,
              210.0,
            ]) ...[
              Container(
                height: 12,
                width: width,
                decoration: BoxDecoration(
                  color: kb.subtle,
                  borderRadius: kb.borderRadiusMenuItem,
                ),
              ),
              const SizedBox(height: 9),
            ],
            const SizedBox(height: 10),
            Container(
              height: 120,
              width: double.infinity,
              decoration: BoxDecoration(
                color: kb.subtle,
                borderRadius: kb.borderRadiusTile,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
