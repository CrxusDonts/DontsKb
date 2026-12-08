// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

@immutable
class AgentSystemActionChange {
  const AgentSystemActionChange({
    required this.label,
    this.before,
    this.after,
  });

  final String label;
  final String? before;
  final String? after;

  static AgentSystemActionChange? tryFromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = agentMap(raw);
    final label = kbNonEmptyString(map['label']);
    if (label == null) return null;
    return AgentSystemActionChange(
      label: label,
      before: kbNonEmptyString(map['before']),
      after: kbNonEmptyString(map['after']),
    );
  }
}

@immutable
class AgentSystemActionDetail {
  const AgentSystemActionDetail({
    required this.domain,
    required this.action,
    required this.title,
    required this.summary,
    required this.riskLevel,
    required this.requiresExplicitApproval,
    this.targetRef,
    this.targetLabel,
    this.changes = const [],
  });

  final String domain;
  final String action;
  final String title;
  final String summary;
  final String riskLevel;
  final bool requiresExplicitApproval;
  final Map<String, dynamic>? targetRef;
  final String? targetLabel;
  final List<AgentSystemActionChange> changes;

  static AgentSystemActionDetail? tryFromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = agentMap(raw);
    final domain = kbNonEmptyString(map['domain']);
    final action = kbNonEmptyString(map['action']);
    final title = kbNonEmptyString(map['title']);
    if (domain == null || action == null || title == null) return null;
    final rawTarget = map['targetRef'];
    final targetRef = rawTarget is Map ? agentMap(rawTarget) : null;
    final rawChanges = map['changes'];
    final changes = <AgentSystemActionChange>[
      if (rawChanges is List)
        for (final entry in rawChanges)
          ?AgentSystemActionChange.tryFromJson(entry),
    ];
    return AgentSystemActionDetail(
      domain: domain,
      action: action,
      title: title,
      summary: kbNonEmptyString(map['summary']) ?? '',
      riskLevel: kbNonEmptyString(map['riskLevel']) ?? 'low',
      requiresExplicitApproval: map['requiresExplicitApproval'] == true,
      targetRef: targetRef != null && targetRef.isNotEmpty ? targetRef : null,
      targetLabel: kbNonEmptyString(map['targetLabel']),
      changes: List<AgentSystemActionChange>.unmodifiable(changes),
    );
  }
}

String agentSystemActionDomainLabel(String domain) => switch (domain) {
  'capture' => '收集箱',
  'document' => '文档',
  'blog' => '博客',
  'workspace' => '工作区',
  _ => '系统操作',
};

IconData agentSystemActionDomainIcon(String domain) => switch (domain) {
  'capture' => LucideIcons.inbox,
  'document' => LucideIcons.fileText,
  'blog' => LucideIcons.globe,
  'workspace' => LucideIcons.slidersHorizontal,
  _ => LucideIcons.shieldCheck,
};

({String label, KbStatusTone tone}) agentSystemActionRiskMeta(
  String riskLevel,
) => switch (riskLevel) {
  'high' => (label: '高风险', tone: KbStatusTone.danger),
  'medium' => (label: '中风险', tone: KbStatusTone.warning),
  _ => (label: '低风险', tone: KbStatusTone.neutral),
};

class AgentSystemActionChangesList extends StatelessWidget {
  const AgentSystemActionChangesList({super.key, required this.changes});

  final List<AgentSystemActionChange> changes;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      key: const ValueKey('agent-system-action-changes'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.55),
        borderRadius: kb.borderRadiusRibbon,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (var i = 0; i < changes.length; i++) ...[
            if (i > 0) Divider(height: 10, thickness: 0.5, color: kb.hairline),
            _ChangeRow(change: changes[i]),
          ],
        ],
      ),
    );
  }
}

class _ChangeRow extends StatelessWidget {
  const _ChangeRow({required this.change});

  final AgentSystemActionChange change;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasBefore = change.before != null;
    final hasAfter = change.after != null;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 64, maxWidth: 112),
          child: Text(
            change.label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fgMuted,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Wrap(
            spacing: 6,
            runSpacing: 2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              if (hasBefore)
                Text(
                  change.before!,
                  style: kb
                      .uiTextStyle(
                        fontSize: 12,
                        color: hasAfter ? kb.fgFaint : kb.fgMuted,
                      )
                      .copyWith(
                        decoration: hasAfter
                            ? TextDecoration.lineThrough
                            : null,
                      ),
                ),
              if (hasBefore && hasAfter)
                Icon(LucideIcons.arrowRight, size: 11, color: kb.fgFaint),
              if (hasAfter)
                Text(
                  change.after!,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: kb.ink,
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
