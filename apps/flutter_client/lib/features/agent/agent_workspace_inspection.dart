// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_workspace_data.dart';

/// Browses files and reference materials in the current workspace snapshot.
class AgentWorkspaceFiles extends StatelessWidget {
  const AgentWorkspaceFiles({
    super.key,
    required this.view,
    required this.selected,
    required this.selectedPath,
    required this.requestedPath,
    required this.iconForItem,
    required this.buildAssetPreview,
    required this.onSelectFile,
    required this.onOpenMaterial,
  });

  final AgentWorkspaceData view;
  final Map<String, dynamic>? selected;
  final String? selectedPath, requestedPath;
  final IconData Function(Map<String, dynamic>) iconForItem;
  final Widget Function(BuildContext, Map<String, dynamic>) buildAssetPreview;
  final ValueChanged<String> onSelectFile;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selected = this.selected;
    final target = requestedPath;
    final files = {for (final file in view.files) workspaceFilePath(file): file}
      ..remove('');
    if (files.isEmpty && view.materials.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (view.sandbox.isNotEmpty) _sandboxStatusStrip(context, view),
          Expanded(
            child: KbEmptyState(
              icon: LucideIcons.fileCode,
              title: target == null ? '暂无文件' : '找不到工作区文件：$target',
            ),
          ),
        ],
      );
    }

    if (files.isEmpty && view.materials.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.all(14),
        children: <Widget>[
          if (view.sandbox.isNotEmpty) ...<Widget>[
            _sandboxStatusStrip(context, view, boxed: true),
            const SizedBox(height: 12),
          ],
          SettingsGroup(
            title: '参考来源',
            children: <Widget>[
              for (final material in view.materials)
                SettingsRow(
                  leading: Icon(
                    LucideIcons.bookOpen,
                    size: 15,
                    color: kb.fgMuted,
                  ),
                  title: '${material['title'] ?? '材料'}',
                  description:
                      '${agentMap(material['card'])['summary'] ?? '修订 ${material['revision'] ?? '—'}'}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: kb.fgFaint,
                  ),
                  onTap: () => onOpenMaterial(material),
                ),
            ],
          ),
        ],
      );
    }

    final preview = selected == null
        ? KbEmptyState(
            icon: LucideIcons.fileCode,
            title: target == null ? '暂无文件' : '找不到工作区文件：$target',
          )
        : selected['assetId'] is String
        ? buildAssetPreview(context, selected)
        : Center(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Text(
                '$selectedPath\n仅在沙箱临时目录中，尚未持久化为可下载文件。',
                textAlign: TextAlign.center,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
              ),
            ),
          );

    final deliveredEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final fileEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final draftEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final inputEntries = <MapEntry<String, Map<String, dynamic>>>[];
    final scratchEntries = <MapEntry<String, Map<String, dynamic>>>[];
    for (final entry in files.entries) {
      if (entry.value['role'] == 'input') {
        inputEntries.add(entry);
      } else {
        switch (classifyWorkspaceOutput(
          entry.value,
          taskId: view.task['id'],
          deliveries: view.deliveries,
        )) {
          case WorkspaceOutputCategory.delivered:
            deliveredEntries.add(entry);
          case WorkspaceOutputCategory.draft:
            draftEntries.add(entry);
          case WorkspaceOutputCategory.file:
            fileEntries.add(entry);
          case WorkspaceOutputCategory.scratch:
            scratchEntries.add(entry);
        }
      }
    }

    Widget sectionHeading(String title) => Padding(
      padding: const EdgeInsets.fromLTRB(8, 10, 8, 4),
      child: Text(
        title,
        style: kb.uiTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: kb.fgFaint,
        ),
      ),
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth >= 560) {
          return Row(
            children: <Widget>[
              Container(
                width: 192,
                color: kb.panel,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.all(8),
                        children: <Widget>[
                          if (deliveredEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('正式交付'),
                            for (final entry in deliveredEntries)
                              _FileTreeRow(
                                icon: iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: entry.value['version'] is int
                                    ? 'v${entry.value['version']}'
                                    : null,
                                selected: entry.key == selectedPath,
                                onTap: () => onSelectFile(entry.key),
                              ),
                          ],
                          if (draftEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('草稿'),
                            for (final entry in draftEntries)
                              _FileTreeRow(
                                icon: iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: '草稿',
                                selected: entry.key == selectedPath,
                                onTap: () => onSelectFile(entry.key),
                              ),
                          ],
                          if (fileEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('工作区文件'),
                            for (final entry in fileEntries)
                              _FileTreeRow(
                                icon: iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: '草稿',
                                selected: entry.key == selectedPath,
                                onTap: () => onSelectFile(entry.key),
                              ),
                          ],
                          if (inputEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('输入文件'),
                            for (final entry in inputEntries)
                              _FileTreeRow(
                                icon: iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                badge: '输入',
                                selected: entry.key == selectedPath,
                                onTap: () => onSelectFile(entry.key),
                              ),
                          ],
                          if (scratchEntries.isNotEmpty) ...<Widget>[
                            sectionHeading('检查与调试'),
                            for (final entry in scratchEntries)
                              _FileTreeRow(
                                icon: iconForItem(entry.value),
                                label:
                                    '${entry.value['fileName'] ?? entry.key}',
                                selected: entry.key == selectedPath,
                                onTap: () => onSelectFile(entry.key),
                              ),
                          ],
                          if (view.materials.isNotEmpty) ...<Widget>[
                            sectionHeading('参考来源'),
                            for (final material in view.materials)
                              _FileTreeRow(
                                icon: LucideIcons.bookOpen,
                                label: '${material['title'] ?? '材料'}',
                                selected: false,
                                onTap: () => onOpenMaterial(material),
                              ),
                          ],
                        ],
                      ),
                    ),
                    if (view.sandbox.isNotEmpty)
                      _sandboxStatusStrip(context, view, topBorder: true),
                  ],
                ),
              ),
              VerticalDivider(width: 1, thickness: 1, color: kb.line),
              Expanded(child: preview),
            ],
          );
        }

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Container(
              color: kb.surface,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: <Widget>[
                    for (final entry in files.entries) ...<Widget>[
                      AgentWorkspaceItemPill(
                        icon: iconForItem(entry.value),
                        label: '${entry.value['fileName'] ?? entry.key}',
                        selected: entry.key == selectedPath,
                        onTap: () => onSelectFile(entry.key),
                      ),
                      const SizedBox(width: 6),
                    ],
                    for (final material in view.materials) ...<Widget>[
                      AgentWorkspaceItemPill(
                        icon: LucideIcons.bookOpen,
                        label: '${material['title'] ?? '材料'}',
                        selected: false,
                        onTap: () => onOpenMaterial(material),
                      ),
                      const SizedBox(width: 6),
                    ],
                  ],
                ),
              ),
            ),
            Divider(height: 1, thickness: 1, color: kb.line),
            if (view.sandbox.isNotEmpty) _sandboxStatusStrip(context, view),
            Expanded(child: preview),
          ],
        );
      },
    );
  }
}

class AgentWorkspaceTerminal extends StatelessWidget {
  const AgentWorkspaceTerminal({super.key, required this.view});

  final AgentWorkspaceData view;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (view.commands.isEmpty) {
      return const KbEmptyState(icon: LucideIcons.terminal, title: '暂无终端记录');
    }
    return ListView(
      padding: const EdgeInsets.all(12),
      children: <Widget>[
        for (final command in view.commands)
          _TerminalCommandCard(
            command: command,
            initiallyExpanded: view.commands.length <= 2,
          ),
        if (view.sandbox.isNotEmpty) ...<Widget>[
          const SizedBox(height: 4),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Text(
              '沙箱状态：${_sandboxStatusLabel(view.sandbox['status'])} · '
              '${view.sandbox['allowInternet'] == true ? '已允许联网' : '离线隔离'}',
              style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
            ),
          ),
        ],
      ],
    );
  }
}

Widget _sandboxStatusStrip(
  BuildContext context,
  AgentWorkspaceData view, {
  bool topBorder = false,
  bool boxed = false,
}) {
  final kb = context.kb;
  final status = _sandboxStatusLabel(view.sandbox['status']);
  final network = view.sandbox['allowInternet'] == true ? '允许联网' : '离线隔离';
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
    decoration: boxed
        ? BoxDecoration(
            color: kb.surface,
            borderRadius: kb.borderRadiusCard,
            border: Border.all(color: kb.line),
          )
        : BoxDecoration(
            color: kb.surface,
            border: topBorder
                ? Border(top: BorderSide(color: kb.line))
                : Border(bottom: BorderSide(color: kb.line)),
          ),
    child: Row(
      children: <Widget>[
        Icon(LucideIcons.terminal, size: 13, color: kb.fgMuted),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            '沙箱 · $status · $network',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
          ),
        ),
      ],
    ),
  );
}

String _sandboxStatusLabel(Object? raw) => switch (raw) {
  'ready' => '已就绪',
  'running' => '运行中',
  'idle' => '空闲',
  'starting' => '启动中',
  'stopped' => '已停止',
  'failed' || 'error' => '异常',
  _ => '未知',
};

class AgentWorkspaceItemPill extends StatefulWidget {
  const AgentWorkspaceItemPill({
    super.key,
    required this.icon,
    required this.label,
    this.badge,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String? badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<AgentWorkspaceItemPill> createState() => _AgentWorkspaceItemPillState();
}

class _AgentWorkspaceItemPillState extends State<AgentWorkspaceItemPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.selected
        ? kb.surface
        : _hovered
        ? kb.hover
        : kb.subtle;
    final fg = widget.selected ? kb.fg : kb.fgMuted;

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 196),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  widget.icon,
                  size: 12.5,
                  color: widget.selected ? kb.primary : kb.fgMuted,
                ),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    widget.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: fg,
                    ),
                  ),
                ),
                if (widget.badge case final badge?) ...<Widget>[
                  const SizedBox(width: 4),
                  Text(
                    badge,
                    style: kb.monoTextStyle(
                      fontSize: 10,
                      color: widget.selected ? kb.tintFg : kb.fgFaint,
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

class _FileTreeRow extends StatefulWidget {
  const _FileTreeRow({
    required this.icon,
    required this.label,
    this.badge,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String? badge;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_FileTreeRow> createState() => _FileTreeRowState();
}

class _FileTreeRowState extends State<_FileTreeRow> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          margin: const EdgeInsets.only(bottom: 2),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.subtle
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(
                widget.icon,
                size: 13.5,
                color: widget.selected ? kb.primary : kb.fgMuted,
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.fg : kb.fgMuted,
                  ),
                ),
              ),
              if (widget.badge case final badge?) ...<Widget>[
                const SizedBox(width: 4),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 1,
                  ),
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    badge,
                    style: kb.uiTextStyle(fontSize: 10, color: kb.fgMuted),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _TerminalCommandCard extends StatefulWidget {
  const _TerminalCommandCard({
    required this.command,
    required this.initiallyExpanded,
  });

  final Map<String, dynamic> command;
  final bool initiallyExpanded;

  @override
  State<_TerminalCommandCard> createState() => _TerminalCommandCardState();
}

class _TerminalCommandCardState extends State<_TerminalCommandCard> {
  late bool _expanded = widget.initiallyExpanded;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final command = widget.command;
    final state = command['state'];
    final exitCode = command['exitCode'];
    final stdout = '${command['stdout'] ?? ''}';
    final stderr = '${command['stderr'] ?? ''}';
    final hasOutput = stdout.isNotEmpty || stderr.isNotEmpty;
    final ok =
        exitCode == 0 ||
        (exitCode == null && const {'completed', 'succeeded'}.contains(state));
    final failed =
        (exitCode is int && exitCode != 0) ||
        const {'failed', 'timed_out'}.contains(state);
    final statusLabel =
        const {
          'running': '执行中',
          'completed': '已完成',
          'succeeded': '已完成',
          'failed': '失败',
          'cancelled': '已取消',
          'timed_out': '已超时',
          'queued': '排队中',
        }[state] ??
        '${state ?? '未知'}';
    final exitText = exitCode != null ? 'exit $exitCode' : statusLabel;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: kb.codeBg,
        borderRadius: kb.borderRadiusCard,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            onTap: hasOutput
                ? () => setState(() => _expanded = !_expanded)
                : null,
            child: Container(
              color: kb.codeHead,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: <Widget>[
                  Text(
                    '\$',
                    style: kb.monoTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: kb.codeMuted,
                    ),
                  ),
                  const SizedBox(width: 7),
                  Expanded(
                    child: SelectableText(
                      '${command['command'] ?? '命令'}',
                      style: kb.monoTextStyle(fontSize: 12.5, color: kb.codeFg),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: ok
                          ? kb.success.withValues(alpha: 0.18)
                          : failed
                          ? kb.danger.withValues(alpha: 0.2)
                          : kb.codeBg,
                      borderRadius: BorderRadius.circular(5),
                    ),
                    child: Text(
                      exitText,
                      style: kb.monoTextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                        color: ok
                            ? kb.success
                            : failed
                            ? kb.danger
                            : kb.codeMuted,
                      ),
                    ),
                  ),
                  if (hasOutput) ...<Widget>[
                    const SizedBox(width: 6),
                    Icon(
                      _expanded
                          ? LucideIcons.chevronDown
                          : LucideIcons.chevronRight,
                      size: 14,
                      color: kb.codeMuted,
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (_expanded && hasOutput)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (stdout.isNotEmpty) ...<Widget>[
                    Text(
                      '标准输出',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.codeMuted),
                    ),
                    const SizedBox(height: 4),
                    SelectableText(
                      stdout,
                      style: kb.monoTextStyle(
                        fontSize: 12,
                        height: 1.5,
                        color: kb.codeFg,
                      ),
                    ),
                  ],
                  if (stderr.isNotEmpty) ...<Widget>[
                    if (stdout.isNotEmpty) const SizedBox(height: 10),
                    Text(
                      '标准错误',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.danger),
                    ),
                    const SizedBox(height: 4),
                    SelectableText(
                      stderr,
                      style: kb.monoTextStyle(
                        fontSize: 12,
                        height: 1.5,
                        color: kb.danger,
                      ),
                    ),
                  ],
                  if (command['truncated'] == true) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      '输出已截断',
                      style: kb.uiTextStyle(fontSize: 11, color: kb.codeMuted),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}
