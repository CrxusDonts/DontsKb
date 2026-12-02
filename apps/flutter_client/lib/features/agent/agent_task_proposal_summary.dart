// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

class AgentTaskProposalSummary extends StatefulWidget {
  const AgentTaskProposalSummary({
    super.key,
    required this.proposal,
    required this.onTap,
  });

  final Map<String, dynamic> proposal;
  final VoidCallback onTap;

  @override
  State<AgentTaskProposalSummary> createState() =>
      _AgentTaskProposalSummaryState();
}

class _AgentTaskProposalSummaryState extends State<AgentTaskProposalSummary> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final proposal = widget.proposal;
    final meta = agentProposalStatusMeta(proposal['status']);
    final kind = proposal['kind'];
    final isDocument = kind == 'document_create' || kind == 'document_edit';
    final icon = switch (kind) {
      'document_create' || 'document_edit' => LucideIcons.filePenLine,
      'capture_create' || 'capture_note' => LucideIcons.inbox,
      'mcp_action' => LucideIcons.plug,
      _ => LucideIcons.shieldCheck,
    };
    final pending = proposal['status'] == 'pending';
    final summary = '${proposal['summary'] ?? '提案'}';
    final preview = proposal['preview'] is String
        ? (proposal['preview'] as String).trim()
        : null;
    final diffStats = _extractProposalDiffCounts(proposal);
    final baseRevision = proposal['baseRevision'];
    final showRevision =
        kind == 'document_edit' && baseRevision is int && baseRevision > 0;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              border: Border.all(color: kb.line),
              boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: pending ? kb.accentSoft : kb.subtle,
                        borderRadius: kb.borderRadiusControl,
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        pending ? LucideIcons.shieldQuestion : icon,
                        size: 16,
                        color: pending ? kb.accent : kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            summary,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              height: 1.35,
                              color: kb.fg,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              KbStatusPill(
                                label: meta.label,
                                tone: pending
                                    ? KbStatusTone.primary
                                    : meta.tone,
                                showDot: pending,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                              ),
                              if (showRevision)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.subtle,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    'v$baseRevision',
                                    style: kb.monoTextStyle(
                                      fontSize: 11,
                                      height: 1.2,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                              if (diffStats != null && diffStats.added > 0)
                                _DiffCountPill(
                                  label: '+${diffStats.added}',
                                  added: true,
                                ),
                              if (diffStats != null && diffStats.removed > 0)
                                _DiffCountPill(
                                  label: '-${diffStats.removed}',
                                  added: false,
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (pending)
                      ShadButton(
                        size: ShadButtonSize.sm,
                        onPressed: widget.onTap,
                        child: Text(isDocument ? '查看差异' : '审阅'),
                      )
                    else
                      Icon(
                        LucideIcons.chevronRight,
                        size: 16,
                        color: _hovered ? kb.fgMuted : kb.fgFaint,
                      ),
                  ],
                ),
                if (preview != null && preview.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.paper,
                      borderRadius: kb.borderRadiusMenuItem,
                    ),
                    child: Text(
                      preview,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.fgMuted,
                      ),
                    ),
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

class _DiffCountPill extends StatelessWidget {
  const _DiffCountPill({required this.label, required this.added});

  final String label;
  final bool added;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = added ? kb.successTint : kb.dangerTint;
    final fg = added ? kb.success : kb.danger;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(5),
      ),
      child: Text(
        label,
        style: kb.monoTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.2,
          color: fg,
        ),
      ),
    );
  }
}

({int added, int removed})? _extractProposalDiffCounts(
  Map<String, dynamic> proposal,
) {
  final stats = agentMap(proposal['diffStats']);
  final explicitAdded = proposal['addedLines'] ?? stats['added'];
  final explicitRemoved = proposal['removedLines'] ?? stats['removed'];
  if (explicitAdded is int || explicitRemoved is int) {
    final added = explicitAdded is int ? explicitAdded : 0;
    final removed = explicitRemoved is int ? explicitRemoved : 0;
    if (added > 0 || removed > 0) return (added: added, removed: removed);
  }
  final preview = proposal['preview'];
  if (preview is String && preview.isNotEmpty) {
    var added = 0;
    var removed = 0;
    for (final line in preview.split(RegExp(r'\r?\n'))) {
      if (line.startsWith('+') && !line.startsWith('+++')) {
        added++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        removed++;
      }
    }
    if (added > 0 || removed > 0) return (added: added, removed: removed);
  }
  return null;
}
