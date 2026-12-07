// Shares Flutter Material InkWell/TextField semantics with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

class AgentConversationSearchField extends StatelessWidget {
  const AgentConversationSearchField({
    super.key,
    required this.controller,
    required this.onChanged,
    this.touch = false,
  });

  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final bool touch;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return TextField(
      controller: controller,
      onChanged: onChanged,
      style: kb.uiTextStyle(fontSize: touch ? 13.5 : 12.5, color: kb.fg),
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: touch ? kb.well.withValues(alpha: 0.7) : kb.subtle,
        contentPadding: EdgeInsets.symmetric(
          horizontal: touch ? 10 : 8,
          vertical: touch ? 10 : 7.5,
        ),
        prefixIcon: Icon(
          LucideIcons.search,
          size: touch ? 15 : 14,
          color: kb.fgFaint,
        ),
        prefixIconConstraints: BoxConstraints(
          minWidth: touch ? 34 : 30,
          minHeight: touch ? 36 : 28,
        ),
        suffixIcon: controller.text.isEmpty
            ? null
            : IconButton(
                tooltip: '清空搜索',
                padding: EdgeInsets.zero,
                constraints: BoxConstraints(
                  minWidth: touch ? 36 : 26,
                  minHeight: touch ? 36 : 26,
                ),
                onPressed: () {
                  controller.clear();
                  onChanged('');
                },
                icon: Icon(LucideIcons.x, size: 13, color: kb.fgFaint),
              ),
        hintText: touch ? '搜索历史对话…' : '搜索会话',
        hintStyle: kb.uiTextStyle(
          fontSize: touch ? 13.5 : 12.5,
          color: kb.fgFaint,
        ),
        border: OutlineInputBorder(
          borderRadius: touch ? kb.borderRadiusFull : kb.borderRadiusControl,
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: touch ? kb.borderRadiusFull : kb.borderRadiusControl,
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: touch ? kb.borderRadiusFull : kb.borderRadiusControl,
          borderSide: BorderSide.none,
        ),
      ),
    );
  }
}

class AgentConversationDateGroupHeader extends StatefulWidget {
  const AgentConversationDateGroupHeader({
    super.key,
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
  State<AgentConversationDateGroupHeader> createState() =>
      _AgentConversationDateGroupHeaderState();
}

class _AgentConversationDateGroupHeaderState
    extends State<AgentConversationDateGroupHeader> {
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
                    style: kb.tabularTextStyle(fontSize: 11, color: kb.ink3),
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

class AgentConversationTile extends StatefulWidget {
  const AgentConversationTile({
    super.key,
    required this.touch,
    required this.conversation,
    required this.selected,
    required this.onSelect,
    required this.onLocateAttention,
  });

  final Map<String, dynamic> conversation;
  final bool selected, touch;
  final VoidCallback onSelect;
  final ValueChanged<Map<String, dynamic>> onLocateAttention;

  @override
  State<AgentConversationTile> createState() => _AgentConversationTileState();
}

class _AgentConversationTileState extends State<AgentConversationTile> {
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
                tone: KbStatusTone.primary,
                showDot: true,
                padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              )
            : isQueued
            ? KbBreathingDot(color: kb.fgMuted, size: 6.5)
            : KbSpinner(color: kb.accent);
        final canLocate = singleItem['taskId'] is String;
        return Tooltip(
          message: tooltip,
          child: canLocate
              ? InkWell(
                  borderRadius: kb.borderRadiusMenuItem,
                  onTap: () => widget.onLocateAttention(singleItem),
                  child: Container(
                    constraints: BoxConstraints(
                      minHeight: widget.touch ? 48 : 0,
                    ),
                    padding: isApproval
                        ? EdgeInsets.zero
                        : const EdgeInsets.all(4),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      widthFactor: 1,
                      heightFactor: 1,
                      child: indicator,
                    ),
                  ),
                )
              : indicator,
        );
      }
      if (pendingApprovals > 0) {
        return KbStatusPill(
          label: '$pendingApprovals',
          tone: KbStatusTone.primary,
          showDot: true,
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        );
      }
      if (hasRunning) {
        return KbSpinner(color: kb.accent, label: '执行中');
      }
      return KbBreathingDot(color: kb.fgMuted, size: 6.5);
    }

    final tileRadius = showDisambiguationList
        ? kb.borderRadiusTile
        : kb.borderRadiusFull;
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Container(
          decoration: BoxDecoration(
            color: selected
                ? kb.well
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: tileRadius,
          ),
          child: Material(
            color: Colors.transparent,
            borderRadius: tileRadius,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                InkWell(
                  borderRadius: tileRadius,
                  onTap: widget.onSelect,
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: widget.touch ? 48 : 0,
                    ),
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: widget.touch ? 10 : 8,
                      ),
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: Text(
                              '${widget.conversation['title'] ?? '新会话'}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: widget.touch ? 14 : 13,
                                fontWeight: selected
                                    ? FontWeight.w600
                                    : FontWeight.w400,
                                color: selected ? kb.ink : kb.ink2,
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
                ),
                if (showDisambiguationList)
                  for (final target in distinctLocatable)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(8, 0, 8, 4),
                      child: InkWell(
                        borderRadius: kb.borderRadiusRibbon,
                        onTap: () => widget.onLocateAttention(target),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 3.5,
                          ),
                          decoration: BoxDecoration(
                            color: target['kind'] == 'approval'
                                ? kb.accentSoft
                                : kb.glassSolid,
                            borderRadius: kb.borderRadiusRibbon,
                          ),
                          child: Row(
                            children: <Widget>[
                              if (target['kind'] != 'approval' &&
                                  target['status'] != 'queued')
                                KbSpinner(color: kb.accent)
                              else
                                KbBreathingDot(
                                  color: target['kind'] == 'approval'
                                      ? kb.accent
                                      : kb.fgMuted,
                                  size: 6,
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
                                        ? kb.accentFg
                                        : kb.fgMuted,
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
