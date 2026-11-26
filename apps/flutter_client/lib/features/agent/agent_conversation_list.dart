// Shares Flutter Material InkWell/TextField semantics with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_quick_menu.dart';

/// Warm Editorial conversation sidebar supporting local calendar date groups,
/// compact search, entity-card "新对话" action, and optional [header]/[footer]
/// slots for mounting inside the unified workspace shell.
class AgentConversationList extends StatelessWidget {
  const AgentConversationList({
    super.key,
    required this.conversations,
    required this.selectedId,
    required this.searchController,
    required this.expandedGroups,
    required this.collapsedSearchGroups,
    required this.onCreateConversation,
    required this.onSelectConversation,
    required this.onLocateAttention,
    required this.onSearchChanged,
    required this.onToggleGroup,
    this.header,
    this.footer,
  });

  final List<Map<String, dynamic>> conversations;
  final String? selectedId;
  final TextEditingController searchController;
  final Set<String> expandedGroups;
  final Set<String> collapsedSearchGroups;
  final VoidCallback onCreateConversation;
  final ValueChanged<String> onSelectConversation;
  final void Function(String conversationId, Map<String, dynamic> target)
  onLocateAttention;
  final ValueChanged<String> onSearchChanged;
  final ValueChanged<String> onToggleGroup;
  final Widget? header;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final query = searchController.text;
    final searching = query.isNotEmpty;
    final entries =
        conversations
            .where(
              (c) => '${c['title'] ?? ''}'.toLowerCase().contains(
                query.toLowerCase(),
              ),
            )
            .toList()
          ..sort(
            (a, b) =>
                '${b['updatedAt'] ?? ''}'.compareTo('${a['updatedAt'] ?? ''}'),
          );
    final groups = groupAgentConversations(entries, DateTime.now());

    return ColoredBox(
      color: kb.sidebar,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          ?header,
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 10, 10, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _NewConversationCardButton(onPressed: onCreateConversation),
                if (conversations.isNotEmpty || searching) ...<Widget>[
                  const SizedBox(height: 8),
                  _ConversationSearchField(
                    controller: searchController,
                    onChanged: onSearchChanged,
                  ),
                ],
              ],
            ),
          ),
          Expanded(
            child: entries.isEmpty
                ? Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 20,
                    ),
                    child: Text(
                      searching ? '没有匹配的会话' : '暂无历史会话',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(8, 2, 8, 12),
                    children: <Widget>[
                      for (final group in groups) ...<Widget>[
                        _DateGroupHeader(
                          label: group.label,
                          count: group.items.length,
                          expanded: searching
                              ? !collapsedSearchGroups.contains(group.label)
                              : expandedGroups.contains(group.label),
                          onTap: () => onToggleGroup(group.label),
                        ),
                        if (searching
                            ? !collapsedSearchGroups.contains(group.label)
                            : expandedGroups.contains(group.label))
                          for (final conversation in group.items)
                            _ConversationTile(
                              conversation: conversation,
                              selected: conversation['id'] == selectedId,
                              onSelect: () =>
                                  onSelectConversation('${conversation['id']}'),
                              onLocateAttention: (target) => onLocateAttention(
                                '${conversation['id']}',
                                target,
                              ),
                            ),
                      ],
                    ],
                  ),
          ),
          ?footer,
        ],
      ),
    );
  }
}

class _NewConversationCardButton extends StatefulWidget {
  const _NewConversationCardButton({required this.onPressed});

  final VoidCallback onPressed;

  @override
  State<_NewConversationCardButton> createState() =>
      _NewConversationCardButtonState();
}

class _NewConversationCardButtonState
    extends State<_NewConversationCardButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: _hovered ? kb.subtle : kb.surface,
        borderRadius: kb.borderRadiusControl,
        child: InkWell(
          borderRadius: kb.borderRadiusControl,
          onTap: widget.onPressed,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusControl,
              border: Border.all(color: _hovered ? kb.lineStrong : kb.line),
              boxShadow: kb.shadowCard,
            ),
            child: Row(
              children: <Widget>[
                Icon(LucideIcons.squarePen, size: 14, color: kb.primary),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '新对话',
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: kb.fg,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ConversationSearchField extends StatelessWidget {
  const _ConversationSearchField({
    required this.controller,
    required this.onChanged,
  });

  final TextEditingController controller;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return TextField(
      controller: controller,
      onChanged: onChanged,
      style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: kb.paper.withValues(alpha: 0.7),
        contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
        prefixIcon: Icon(LucideIcons.search, size: 14, color: kb.fgFaint),
        prefixIconConstraints: const BoxConstraints(
          minWidth: 30,
          minHeight: 28,
        ),
        suffixIcon: controller.text.isEmpty
            ? null
            : IconButton(
                tooltip: '清空搜索',
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
                onPressed: () {
                  controller.clear();
                  onChanged('');
                },
                icon: Icon(LucideIcons.x, size: 13, color: kb.fgFaint),
              ),
        hintText: '搜索会话',
        hintStyle: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
        border: OutlineInputBorder(
          borderRadius: kb.borderRadiusControl,
          borderSide: BorderSide(color: kb.line),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: kb.borderRadiusControl,
          borderSide: BorderSide(color: kb.line),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: kb.borderRadiusControl,
          borderSide: BorderSide(color: kb.primary, width: 1.2),
        ),
      ),
    );
  }
}

class _DateGroupHeader extends StatefulWidget {
  const _DateGroupHeader({
    required this.label,
    required this.count,
    required this.expanded,
    required this.onTap,
  });

  final String label;
  final int count;
  final bool expanded;
  final VoidCallback onTap;

  @override
  State<_DateGroupHeader> createState() => _DateGroupHeaderState();
}

class _DateGroupHeaderState extends State<_DateGroupHeader> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(top: 6, bottom: 2),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: _hovered ? kb.hover : Colors.transparent,
          borderRadius: kb.borderRadiusMenuItem,
          child: InkWell(
            borderRadius: kb.borderRadiusMenuItem,
            onTap: widget.onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
              child: Row(
                children: <Widget>[
                  AnimatedRotation(
                    turns: widget.expanded ? 0.25 : 0,
                    duration: KbMotion.fastOf(context),
                    curve: KbMotion.curve,
                    child: Icon(
                      LucideIcons.chevronRight,
                      size: 13,
                      color: kb.fgFaint,
                    ),
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      widget.label,
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                  Text(
                    '${widget.count}',
                    style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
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

class _ConversationTile extends StatefulWidget {
  const _ConversationTile({
    required this.conversation,
    required this.selected,
    required this.onSelect,
    required this.onLocateAttention,
  });

  final Map<String, dynamic> conversation;
  final bool selected;
  final VoidCallback onSelect;
  final ValueChanged<Map<String, dynamic>> onLocateAttention;

  @override
  State<_ConversationTile> createState() => _ConversationTileState();
}

class _ConversationTileState extends State<_ConversationTile> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selected = widget.selected;
    final attention = agentList(widget.conversation['attention']);
    final distinctLocatable = <Map<String, dynamic>>[];
    final seenTargets = <String>{};
    for (final item in attention) {
      final taskId = item['taskId'];
      if (taskId is! String || taskId.isEmpty) continue;
      final key = '$taskId|${item['kind'] ?? ''}|${item['proposalId'] ?? ''}';
      if (seenTargets.add(key)) {
        distinctLocatable.add(item);
      }
    }
    final showDisambiguationList = distinctLocatable.length > 1;
    final singleItem = !showDisambiguationList && attention.length == 1
        ? attention.first
        : null;
    final pendingApprovals = attention
        .where((item) => item['kind'] == 'approval')
        .length;
    final hasRunning = attention.any(
      (item) => item['kind'] != 'approval' && item['status'] != 'queued',
    );

    Widget buildInlineStatus() {
      if (singleItem != null) {
        final isApproval = singleItem['kind'] == 'approval';
        final isQueued = singleItem['status'] == 'queued';
        final label = isApproval
            ? '待确认'
            : isQueued
            ? '排队中'
            : '处理中';
        final title = '${singleItem['title'] ?? ''}'.trim();
        final tooltip = title.isEmpty ? label : '$label · $title';
        final Widget indicator = isApproval
            ? const KbStatusPill(
                label: '待确认',
                tone: KbStatusTone.warning,
                showDot: true,
                padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              )
            : KbBreathingDot(
                color: isQueued ? kb.fgMuted : kb.success,
                size: 7,
                breathing: !isQueued,
              );
        final canLocate = singleItem['taskId'] is String;
        return Tooltip(
          message: tooltip,
          child: canLocate
              ? InkWell(
                  borderRadius: kb.borderRadiusMenuItem,
                  onTap: () => widget.onLocateAttention(singleItem),
                  child: Padding(
                    padding: isApproval
                        ? EdgeInsets.zero
                        : const EdgeInsets.all(4),
                    child: indicator,
                  ),
                )
              : indicator,
        );
      }
      if (pendingApprovals > 0) {
        return KbStatusPill(
          label: '$pendingApprovals',
          tone: KbStatusTone.warning,
          showDot: true,
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        );
      }
      if (hasRunning) {
        return KbBreathingDot(color: kb.success, size: 7, breathing: true);
      }
      return KbBreathingDot(color: kb.primary, size: 7);
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Container(
          decoration: BoxDecoration(
            color: selected
                ? kb.surface
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusCard,
            border: selected ? Border.all(color: kb.line) : null,
            boxShadow: selected ? kb.shadowCard : null,
          ),
          child: Material(
            color: Colors.transparent,
            borderRadius: kb.borderRadiusCard,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                InkWell(
                  borderRadius: kb.borderRadiusCard,
                  onTap: widget.onSelect,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 7.5,
                    ),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            '${widget.conversation['title'] ?? '新会话'}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: selected
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: selected ? kb.fg : kb.fgMuted,
                            ),
                          ),
                        ),
                        if (attention.isNotEmpty) ...<Widget>[
                          const SizedBox(width: 6),
                          buildInlineStatus(),
                        ],
                      ],
                    ),
                  ),
                ),
                if (showDisambiguationList)
                  for (final target in distinctLocatable)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(8, 0, 8, 4),
                      child: InkWell(
                        borderRadius: kb.borderRadiusMenuItem,
                        onTap: () => widget.onLocateAttention(target),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 3.5,
                          ),
                          decoration: BoxDecoration(
                            color: target['kind'] == 'approval'
                                ? kb.warningTint
                                : kb.tint,
                            borderRadius: kb.borderRadiusMenuItem,
                          ),
                          child: Row(
                            children: <Widget>[
                              KbBreathingDot(
                                color: target['kind'] == 'approval'
                                    ? kb.warning
                                    : target['status'] == 'queued'
                                    ? kb.fgMuted
                                    : kb.success,
                                size: 6,
                                breathing:
                                    target['kind'] != 'approval' &&
                                    target['status'] != 'queued',
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  target['kind'] == 'approval'
                                      ? '待你确认 · ${target['title'] ?? ''}'
                                      : target['status'] == 'queued'
                                      ? '排队中 · ${target['title'] ?? ''}'
                                      : '处理中 · ${target['title'] ?? ''}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w500,
                                    color: target['kind'] == 'approval'
                                        ? kb.warning
                                        : kb.tintFg,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
