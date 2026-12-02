// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_feedback.dart';
import 'agent_ui_kit.dart';

class AgentHome extends StatelessWidget {
  const AgentHome({
    super.key,
    required this.conversations,
    required this.notices,
    required this.onNew,
    required this.onSchedules,
    required this.onSettings,
    required this.onConversation,
    required this.onHistory,
  });
  final List<Map<String, dynamic>> conversations;
  final Iterable<AgentNotice> notices;
  final VoidCallback onNew, onSchedules, onSettings, onHistory;
  final ValueChanged<String> onConversation;
  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: kb.paper,
      child: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 36),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 740),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Agent 首页',
                    style: kb.serifTextStyle(
                      fontSize: 32,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 8,
                    children: [
                      ShadButton(
                        onPressed: onNew,
                        leading: const Icon(LucideIcons.plus, size: 16),
                        child: const Text('开始新对话'),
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
                  Text('最近对话', style: kb.serifTextStyle(fontSize: 19)),
                  if (conversations.isEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Text(
                        '暂无历史会话',
                        style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
                      ),
                    ),
                  for (final conversation in conversations.take(8))
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text('${conversation['title'] ?? '未命名对话'}'),
                      trailing: const Icon(LucideIcons.chevronRight, size: 15),
                      onTap: () => onConversation(conversation['id'] as String),
                    ),
                  if (conversations.length > 8)
                    TextButton(
                      onPressed: onHistory,
                      child: const Text('查看所有对话'),
                    ),
                  for (final notice in notices)
                    AgentStatusBanner(
                      message: notice.message,
                      tone: KbStatusTone.danger,
                      action: notice.retry == null
                          ? null
                          : TextButton(
                              onPressed: notice.retry,
                              child: const Text('重试'),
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
