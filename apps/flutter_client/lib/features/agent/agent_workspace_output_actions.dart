// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_workspace_article_flow.dart';

class AgentWorkspaceArticleMenu extends StatelessWidget {
  const AgentWorkspaceArticleMenu({
    super.key,
    required this.compact,
    required this.onSelect,
  });

  final bool compact;
  final ValueChanged<AgentWorkspaceArticleAction> onSelect;

  @override
  Widget build(BuildContext context) => MenuAnchor(
    builder: (context, controller, _) => ShadButton(
      size: ShadButtonSize.sm,
      padding: EdgeInsets.symmetric(horizontal: compact ? 8 : 10, vertical: 0),
      onPressed: controller.isOpen ? controller.close : controller.open,
      leading: compact ? null : const Icon(LucideIcons.filePlus2, size: 13),
      child: const Text('写入文章'),
    ),
    menuChildren: <Widget>[
      MenuItemButton(
        onPressed: () => onSelect(AgentWorkspaceArticleAction.create),
        child: const Text('作为新文章草稿（进入审批）'),
      ),
      MenuItemButton(
        onPressed: () => onSelect(AgentWorkspaceArticleAction.insert),
        child: const Text('插入到已有文章（进入审批）'),
      ),
    ],
  );
}

enum _OutputAction { modify, copy, refresh }

class AgentWorkspaceOutputMenu extends StatelessWidget {
  const AgentWorkspaceOutputMenu({
    super.key,
    required this.hasText,
    required this.onModify,
    required this.onCopy,
    required this.onRefresh,
  });

  final bool hasText;
  final VoidCallback? onModify;
  final VoidCallback onCopy, onRefresh;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return PopupMenuButton<_OutputAction>(
      tooltip: '更多产物操作',
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      iconSize: 15,
      icon: Icon(LucideIcons.ellipsis, size: 15, color: kb.fgMuted),
      color: kb.surface,
      onSelected: (value) => switch (value) {
        _OutputAction.modify => onModify?.call(),
        _OutputAction.copy => onCopy(),
        _OutputAction.refresh => onRefresh(),
      },
      itemBuilder: (_) => <PopupMenuEntry<_OutputAction>>[
        if (onModify != null)
          const PopupMenuItem<_OutputAction>(
            value: _OutputAction.modify,
            child: Text('基于此版本继续修改'),
          ),
        PopupMenuItem<_OutputAction>(
          value: _OutputAction.copy,
          child: Text(hasText ? '复制文本内容' : '复制工作区路径'),
        ),
        const PopupMenuItem<_OutputAction>(
          value: _OutputAction.refresh,
          child: Text('刷新内容'),
        ),
      ],
    );
  }
}
