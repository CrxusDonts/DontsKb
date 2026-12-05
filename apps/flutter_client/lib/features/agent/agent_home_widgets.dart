// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

class AgentHomeMobileNewConversationPill extends StatelessWidget {
  const AgentHomeMobileNewConversationPill({
    super.key,
    required this.onPressed,
  });

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      label: '新对话',
      child: Tooltip(
        message: '新对话',
        child: KbGlassCapsule(
          height: 38,
          child: InkWell(
            borderRadius: kb.borderRadiusFull,
            onTap: onPressed,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(LucideIcons.plus, size: 14, color: kb.amber),
                  const SizedBox(width: 4),
                  Text(
                    '新对话',
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      height: 1.2,
                      color: kb.ink,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class AgentHomeQuickResumePanel extends StatelessWidget {
  const AgentHomeQuickResumePanel({
    super.key,
    required this.conversations,
    required this.compact,
    required this.onConversation,
    this.loading = false,
  });

  final List<Map<String, dynamic>> conversations;
  final bool compact;
  final bool loading;
  final ValueChanged<String> onConversation;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbGlassPanel(
      radius: kb.radiusPanel,
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: conversations.isEmpty && loading
          ? const Padding(
              padding: EdgeInsets.symmetric(horizontal: 18, vertical: 16),
              child: KbLoadingStatus('正在读取最近会话'),
            )
          : Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                for (var i = 0; i < conversations.length; i++) ...<Widget>[
                  AgentHomeQuickResumeRow(
                    conversation: conversations[i],
                    compact: compact,
                    onOpen: () =>
                        onConversation(conversations[i]['id'] as String),
                  ),
                  if (i < conversations.length - 1)
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 40,
                      color: kb.hairline,
                    ),
                ],
              ],
            ),
    );
  }
}

class AgentHomeQuickResumeRow extends StatefulWidget {
  const AgentHomeQuickResumeRow({
    super.key,
    required this.conversation,
    required this.compact,
    required this.onOpen,
  });

  final Map<String, dynamic> conversation;
  final bool compact;
  final VoidCallback onOpen;

  @override
  State<AgentHomeQuickResumeRow> createState() =>
      _AgentHomeQuickResumeRowState();
}

class _AgentHomeQuickResumeRowState extends State<AgentHomeQuickResumeRow> {
  bool _hovered = false;

  String? _shortDate(DateTime? updated, DateTime now) {
    if (updated == null) return null;
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(updated.year, updated.month, updated.day);
    final diffDays = today.difference(day).inDays;
    if (diffDays == 0) {
      final diff = now.difference(updated);
      if (!diff.isNegative && diff.inMinutes < 1) return '刚刚';
      if (!diff.isNegative && diff.inHours < 1) return '${diff.inMinutes} 分钟前';
      return '今天';
    }
    if (diffDays == 1) return '昨天';
    if (updated.year == now.year) return '${updated.month}/${updated.day}';
    return '${updated.year}/${updated.month}/${updated.day}';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = '${widget.conversation['title'] ?? '未命名对话'}';
    final updated = DateTime.tryParse('${widget.conversation['updatedAt']}')
        ?.toLocal();
    final semanticDate = updated == null
        ? null
        : '${updated.year}/${updated.month}/${updated.day}';
    final displayDate = _shortDate(updated, DateTime.now());
    final attention = agentList(widget.conversation['attention']);
    final hasApproval = attention.any((item) => item['kind'] == 'approval');
    final hasAttention = attention.isNotEmpty;
    final attentionLabel = hasApproval ? '待确认' : '处理中';

    final semanticParts = <String>[
      if (hasAttention) attentionLabel,
      if (semanticDate != null) '更新时间 $semanticDate',
    ];

    return Semantics(
      container: true,
      excludeSemantics: true,
      button: true,
      label: title,
      value: semanticParts.isEmpty ? null : semanticParts.join(' · '),
      onTap: widget.onOpen,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onOpen,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: EdgeInsets.symmetric(
              horizontal: 16,
              vertical: widget.compact ? 14 : 11,
            ),
            decoration: BoxDecoration(
              color: !widget.compact && _hovered
                  ? kb.hover
                  : Colors.transparent,
            ),
            child: Row(
              children: <Widget>[
                if (widget.compact) ...<Widget>[
                  SizedBox.square(
                    dimension: 7,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: hasAttention ? kb.amber : kb.ink3,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                ] else ...<Widget>[
                  if (hasAttention)
                    KbBreathingDot(color: kb.amber, size: 7)
                  else
                    Icon(LucideIcons.history, size: 15, color: kb.ink2),
                  const SizedBox(width: 10),
                ],
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.compact ? 15 : 13.5,
                      fontWeight: hasAttention
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: kb.ink,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                if (hasAttention)
                  KbStatusPill(
                    label: attentionLabel,
                    tone: KbStatusTone.primary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2.5,
                    ),
                  )
                else if (displayDate != null)
                  Text(
                    displayDate,
                    style: kb.tabularTextStyle(fontSize: 12.5, color: kb.ink2),
                  ),
                const SizedBox(width: 6),
                Icon(LucideIcons.chevronRight, size: 14, color: kb.ink3),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
