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
    this.approvalMode = 'default',
    this.busy = false,
  });

  final bool compact;
  final ValueChanged<AgentWorkspaceArticleAction> onSelect;
  final String approvalMode;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bypass = approvalMode == 'bypass';
    return MenuAnchor(
      builder: (context, controller, _) => ShadButton(
        size: ShadButtonSize.sm,
        padding: EdgeInsets.symmetric(
          horizontal: compact ? 8 : 10,
          vertical: 0,
        ),
        onPressed: busy
            ? null
            : controller.isOpen
            ? controller.close
            : controller.open,
        leading: busy
            ? KbSpinner(size: 12, color: kb.onGlow)
            : compact
            ? null
            : const Icon(LucideIcons.filePlus2, size: 13),
        child: Text(busy ? '处理中…' : '写入文章'),
      ),
      menuChildren: <Widget>[
        MenuItemButton(
          leadingIcon: Icon(LucideIcons.filePlus2, size: 16, color: kb.ink2),
          onPressed: busy
              ? null
              : () => onSelect(AgentWorkspaceArticleAction.create),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('生成新文章'),
                Text(
                  bypass ? 'Bypass 模式 · 自动写入' : '生成后审阅确认',
                  style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                ),
              ],
            ),
          ),
        ),
        MenuItemButton(
          leadingIcon: Icon(LucideIcons.fileInput, size: 16, color: kb.ink2),
          onPressed: busy
              ? null
              : () => onSelect(AgentWorkspaceArticleAction.insert),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('插入到已有文章…'),
                Text(
                  bypass ? '选择目标 · Bypass 自动写入' : '选择目标 · 生成后确认',
                  style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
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
      onSelected: (value) => switch (value) {
        _OutputAction.modify => onModify?.call(),
        _OutputAction.copy => onCopy(),
        _OutputAction.refresh => onRefresh(),
      },
      itemBuilder: (menuContext) => <PopupMenuEntry<_OutputAction>>[
        if (onModify != null)
          kbPopupMenuItem<_OutputAction>(
            menuContext,
            value: _OutputAction.modify,
            icon: LucideIcons.pencil,
            label: '基于此版本继续修改',
          ),
        kbPopupMenuItem<_OutputAction>(
          menuContext,
          value: _OutputAction.copy,
          icon: LucideIcons.copy,
          label: hasText ? '复制文本内容' : '复制工作区路径',
        ),
        kbPopupMenuItem<_OutputAction>(
          menuContext,
          value: _OutputAction.refresh,
          icon: LucideIcons.refreshCw,
          label: '刷新内容',
        ),
      ],
    );
  }
}
