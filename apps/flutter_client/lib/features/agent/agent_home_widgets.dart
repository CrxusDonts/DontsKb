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

/// Floating top attention pill shown on mobile Agent home when at least one
/// conversation has a pending approval or running task.
class AgentHomeAttentionPill extends StatelessWidget {
  const AgentHomeAttentionPill({
    super.key,
    required this.conversations,
    required this.onTapConversation,
    this.onLocateAttention,
  });

  final List<Map<String, dynamic>> conversations;
  final ValueChanged<String> onTapConversation;
  final void Function(String conversationId, Map<String, dynamic> target)?
  onLocateAttention;

  static ({
    String conversationId,
    Map<String, dynamic> target,
    int approvalCount,
    int totalCount,
    String summaryText,
  })? resolve(List<Map<String, dynamic>> conversations) {
    String? primaryConvId;
    Map<String, dynamic>? primaryTarget;
    String? primaryTitle;
    var approvalCount = 0;
    var totalCount = 0;

    for (final conv in conversations) {
      final convId = conv['id'];
      if (convId is! String || convId.isEmpty) continue;
      final items = agentList(conv['attention']);
      if (items.isEmpty) continue;
      totalCount += items.length;
      for (final item in items) {
        final isApproval = item['kind'] == 'approval';
        if (isApproval) approvalCount++;
        if (primaryTarget == null ||
            (isApproval && primaryTarget['kind'] != 'approval')) {
          primaryConvId = convId;
          primaryTarget = item;
          final itemTitle = '${item['title'] ?? ''}'.trim();
          final convTitle = '${conv['title'] ?? ''}'.trim();
          primaryTitle = itemTitle.isNotEmpty
              ? itemTitle
              : (convTitle.isNotEmpty ? convTitle : '未命名对话');
        }
      }
    }

    if (primaryConvId == null || primaryTarget == null) return null;
    final prefix = approvalCount > 0
        ? '$approvalCount 条待确认提案'
        : '$totalCount 项运行中任务';
    final summaryText = '$prefix · $primaryTitle';
    return (
      conversationId: primaryConvId,
      target: primaryTarget,
      approvalCount: approvalCount,
      totalCount: totalCount,
      summaryText: summaryText,
    );
  }

  @override
  Widget build(BuildContext context) {
    final resolved = resolve(conversations);
    if (resolved == null) return const SizedBox.shrink();
    final kb = context.kb;
    final hasApproval = resolved.approvalCount > 0;
    return Semantics(
      button: true,
      label: resolved.summaryText,
      child: KbGlassCapsule(
        key: const ValueKey('agent-home-attention-pill'),
        height: 44,
        child: InkWell(
          borderRadius: kb.borderRadiusFull,
          onTap: () {
            if (onLocateAttention != null) {
              onLocateAttention!(resolved.conversationId, resolved.target);
            } else {
              onTapConversation(resolved.conversationId);
            }
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(
              children: <Widget>[
                KbBreathingDot(
                  color: kb.amber,
                  size: 8,
                  breathing: !hasApproval,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    resolved.summaryText,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w500,
                      color: kb.ink,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Icon(LucideIcons.arrowRight, size: 15, color: kb.amber),
              ],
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
    this.title,
    this.onViewAll,
  });

  final List<Map<String, dynamic>> conversations;
  final bool compact;
  final bool loading;
  final ValueChanged<String> onConversation;
  final String? title;
  final VoidCallback? onViewAll;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbGlassPanel(
      radius: kb.radiusPanel,
      padding: EdgeInsets.only(top: title != null ? 8 : 4, bottom: 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (title != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
              child: Row(
                children: <Widget>[
                  Semantics(
                    container: true,
                    header: true,
                    headingLevel: 2,
                    child: Text(
                      title!,
                      style: kb.uiTextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: kb.ink,
                      ),
                    ),
                  ),
                  const Spacer(),
                  if (onViewAll != null)
                    TextButton(
                      key: const ValueKey('agent-home-view-all'),
                      style: TextButton.styleFrom(
                        foregroundColor: kb.ink2,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        minimumSize: const Size(0, 32),
                      ),
                      onPressed: onViewAll,
                      child: Text(
                        '全部',
                        style: kb.uiTextStyle(fontSize: 13, color: kb.ink2),
                      ),
                    ),
                ],
              ),
            ),
          if (conversations.isEmpty && loading)
            AgentHomeQuickResumeSkeleton(
              rowCount: compact ? 3 : 2,
              compact: compact,
              embedded: true,
            )
          else if (conversations.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              child: Text(
                '还没有历史对话，直接在下方提问或选择起手式开始。',
                style: kb.uiTextStyle(fontSize: 13.5, color: kb.ink2),
              ),
            )
          else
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
                  indent: compact ? 54 : 40,
                  color: kb.hairline,
                ),
            ],
        ],
      ),
    );
  }
}

class AgentHomeQuickResumeSkeleton extends StatelessWidget {
  const AgentHomeQuickResumeSkeleton({
    super.key,
    required this.rowCount,
    required this.compact,
    this.embedded = false,
  });

  final int rowCount;
  final bool compact;
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final rows = KbSkeleton(
      enabled: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (var i = 0; i < rowCount; i++) ...<Widget>[
            Padding(
              padding: EdgeInsets.symmetric(
                horizontal: compact ? 14 : 18,
                vertical: compact ? 13 : 12,
              ),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: kb.borderRadiusFull,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      i.isEven ? '最近一次对话的标题占位文案长度示例' : '另一次对话的简短标题占位',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(fontSize: 13.5, color: kb.ink),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    '刚刚',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.ink3),
                  ),
                ],
              ),
            ),
            if (i < rowCount - 1)
              Divider(
                height: 0.5,
                thickness: 0.5,
                indent: compact ? 14 : 18,
                endIndent: compact ? 14 : 18,
                color: kb.hairline,
              ),
          ],
        ],
      ),
    );
    if (embedded) return rows;
    return KbGlassPanel(
      radius: kb.radiusPanel,
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: rows,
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
      if (!diff.isNegative && diff.inHours < 1) return '${diff.inMinutes}分钟前';
      if (!diff.isNegative && diff.inHours < 24) return '${diff.inHours}小时前';
      return '今天';
    }
    if (diffDays == 1) return '昨天';
    if (diffDays < 7) return '$diffDays天前';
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
            constraints: BoxConstraints(minHeight: widget.compact ? 52 : 0),
            padding: EdgeInsets.symmetric(
              horizontal: 16,
              vertical: widget.compact ? 10 : 11,
            ),
            decoration: BoxDecoration(
              color: !widget.compact && _hovered
                  ? kb.hover
                  : Colors.transparent,
            ),
            child: Row(
              children: <Widget>[
                if (widget.compact) ...<Widget>[
                  SizedBox(
                    width: 28,
                    child: Center(
                      child: hasAttention
                          ? KbBreathingDot(
                              color: kb.amber,
                              size: 8,
                              breathing: !hasApproval,
                            )
                          : Icon(
                              LucideIcons.messageSquare,
                              size: 16,
                              color: kb.ink2,
                            ),
                    ),
                  ),
                  const SizedBox(width: 10),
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
                      fontSize: widget.compact ? 14.5 : 13.5,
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
                if (!widget.compact) ...<Widget>[
                  const SizedBox(width: 6),
                  Icon(LucideIcons.chevronRight, size: 14, color: kb.ink3),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
