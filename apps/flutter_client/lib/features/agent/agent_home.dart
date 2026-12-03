// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

class AgentHome extends StatelessWidget {
  const AgentHome({
    super.key,
    required this.conversations,
    this.loading = false,
    required this.onSchedules,
    required this.onSettings,
    required this.onConversation,
    required this.onHistory,
  });
  final List<Map<String, dynamic>> conversations;
  final bool loading;
  final VoidCallback onSchedules, onSettings, onHistory;
  final ValueChanged<String> onConversation;
  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: kb.paper,
      child: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 20),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 768),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    container: true,
                    header: true,
                    headingLevel: 1,
                    child: Text(
                      'Agent 首页',
                      style: kb.uiTextStyle(
                        fontSize: 32,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 8,
                    children: [
                      ShadButton.outline(
                        onPressed: onHistory,
                        leading: const Icon(LucideIcons.history, size: 16),
                        child: const Text('历史对话'),
                      ),
                      ShadButton.outline(
                        onPressed: onSchedules,
                        leading: const Icon(
                          LucideIcons.calendarClock,
                          size: 16,
                        ),
                        child: const Text('定时任务'),
                      ),
                      IconButton(
                        tooltip: 'Agent 设置',
                        onPressed: onSettings,
                        icon: const Icon(LucideIcons.settings, size: 18),
                      ),
                    ],
                  ),
                  const SizedBox(height: 28),
                  Material(
                    color: kb.surface,
                    shape: RoundedRectangleBorder(
                      borderRadius: kb.borderRadiusCard,
                      side: BorderSide(color: kb.line),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(18, 16, 18, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Semantics(
                            container: true,
                            header: true,
                            headingLevel: 2,
                            child: Text(
                              '最近会话',
                              style: kb.uiTextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          if (conversations.isEmpty)
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 10),
                              child: loading
                                  ? const KbLoadingStatus('正在读取最近会话')
                                  : Text(
                                      '暂无历史会话',
                                      style: kb.uiTextStyle(
                                        fontSize: 13,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                            ),
                          for (final conversation in conversations.take(8)) ...[
                            _RecentConversation(
                              title: '${conversation['title'] ?? '未命名对话'}',
                              updated: DateTime.tryParse(
                                '${conversation['updatedAt']}',
                              )?.toLocal(),
                              onOpen: () =>
                                  onConversation(conversation['id'] as String),
                            ),
                            Divider(height: 1, color: kb.line),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RecentConversation extends StatelessWidget {
  const _RecentConversation({
    required this.title,
    required this.updated,
    required this.onOpen,
  });
  final String title;
  final DateTime? updated;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final date = switch (updated) {
      final value? => '${value.year}/${value.month}/${value.day}',
      null => null,
    };
    return Semantics(
      container: true,
      excludeSemantics: true,
      button: true,
      label: title,
      value: date == null ? null : '更新时间 $date',
      onTap: onOpen,
      child: ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (date != null)
              Text(
                date,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            const SizedBox(width: 8),
            const Icon(LucideIcons.chevronRight, size: 14),
          ],
        ),
        onTap: onOpen,
      ),
    );
  }
}
