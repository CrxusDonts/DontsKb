// Shares Flutter Material InkWell/TextField semantics with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_conversation_list_items.dart';
import 'agent_mobile_layout.dart';
import 'agent_quick_menu.dart';
import 'agent_ui_kit.dart';

typedef AgentHistorySelection = ({String? id, Map<String, dynamic>? attention});

Future<AgentHistorySelection?> showAgentConversationHistory(
  BuildContext context,
  AgentController controller,
) => Navigator.of(context).push(
  MaterialPageRoute<AgentHistorySelection>(
    fullscreenDialog: true,
    builder: (context) => ensureKbShadTheme(
      context,
      child: _AgentConversationHistory(controller: controller),
    ),
  ),
);

class _AgentConversationHistory extends StatefulWidget {
  const _AgentConversationHistory({required this.controller});

  final AgentController controller;

  @override
  State<_AgentConversationHistory> createState() =>
      _AgentConversationHistoryState();
}

class _AgentConversationHistoryState extends State<_AgentConversationHistory> {
  final _search = TextEditingController();
  final _collapsedGroups = <String>{};

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _select(String? id, [Map<String, dynamic>? attention]) =>
      Navigator.of(context).pop((id: id, attention: attention));

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbAtmosphereBackdrop(
      variant: KbAtmosphereVariant.quiet,
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          foregroundColor: kb.ink,
          leading: const BackButton(),
          title: Text(
            '会话历史',
            style: kb.uiTextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w600,
              color: kb.ink,
            ),
          ),
        ),
        body: SafeArea(
          top: false,
          child: ListenableBuilder(
            listenable: widget.controller,
            builder: (context, _) => AgentConversationList(
              conversations: widget.controller.conversations,
              loading: widget.controller.loadingConversations,
              selectedId: widget.controller.id,
              searchController: _search,
              expandedGroups: const {},
              collapsedSearchGroups: _collapsedGroups,
              fullHistory: true,
              onCreateConversation: () => _select(null),
              onSelectConversation: _select,
              onLocateAttention: _select,
              onSearchChanged: (_) => setState(_collapsedGroups.clear),
              onToggleGroup: (label) => setState(() {
                if (!_collapsedGroups.remove(label)) {
                  _collapsedGroups.add(label);
                }
              }),
            ),
          ),
        ),
      ),
    );
  }
}

/// Native conversation sidebar supporting local calendar date groups,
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
    this.fullHistory = false,
    this.touchMode,
    this.loading = false,
    this.onSchedules,
    this.onSettings,
    this.schedulesSelected = false,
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
  final bool fullHistory;
  final bool? touchMode;
  final bool loading;
  final VoidCallback? onSchedules;
  final VoidCallback? onSettings;
  final bool schedulesSelected;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isTouch = touchMode ?? (fullHistory || agentUsesTouchUi(context));
    final query = searchController.text;
    final searching = query.isNotEmpty;
    final expandedByDefault = searching || fullHistory || isTouch;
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
      color: Colors.transparent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (!isTouch) ?header,
          Padding(
            padding: isTouch
                ? const EdgeInsets.fromLTRB(12, 12, 12, 8)
                : const EdgeInsets.fromLTRB(10, 10, 10, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (isTouch)
                  Material(
                    color: kb.well,
                    borderRadius: kb.borderRadiusFull,
                    child: InkWell(
                      key: const ValueKey('agent-touch-new-conversation'),
                      borderRadius: kb.borderRadiusFull,
                      onTap: () {
                        WorkspaceMobileDrawerScope.maybeOf(
                          context,
                        )?.closeDrawer();
                        onCreateConversation();
                      },
                      child: SizedBox(
                        height: 44,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: <Widget>[
                            Icon(LucideIcons.plus, size: 16, color: kb.amber),
                            const SizedBox(width: 6),
                            Text(
                              '新对话',
                              style: kb.uiTextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  )
                else ...<Widget>[
                  TextButton.icon(
                    style: TextButton.styleFrom(
                      alignment: Alignment.centerLeft,
                      foregroundColor: kb.ink,
                      shape: const StadiumBorder(),
                    ),
                    icon: Icon(LucideIcons.squarePen, size: 15, color: kb.ink2),
                    onPressed: () {
                      WorkspaceMobileDrawerScope.maybeOf(
                        context,
                      )?.closeDrawer();
                      onCreateConversation();
                    },
                    label: const Text('新对话'),
                  ),
                  if (onSchedules != null)
                    TextButton.icon(
                      key: const ValueKey('agent-sidebar-schedules'),
                      style: TextButton.styleFrom(
                        alignment: Alignment.centerLeft,
                        backgroundColor: schedulesSelected
                            ? kb.well
                            : Colors.transparent,
                        foregroundColor: schedulesSelected ? kb.ink : kb.ink2,
                        shape: const StadiumBorder(),
                      ),
                      onPressed: () {
                        WorkspaceMobileDrawerScope.maybeOf(
                          context,
                        )?.closeDrawer();
                        onSchedules!();
                      },
                      icon: Icon(
                        LucideIcons.calendarClock,
                        size: 16,
                        color: schedulesSelected ? kb.amber : kb.ink2,
                      ),
                      label: const Text('定时任务'),
                    ),
                ],
                if (conversations.isNotEmpty || searching) ...<Widget>[
                  SizedBox(height: isTouch ? 10 : 8),
                  AgentConversationSearchField(
                    controller: searchController,
                    onChanged: onSearchChanged,
                    touch: isTouch,
                  ),
                ],
              ],
            ),
          ),
          Expanded(
            child: AnimatedSwitcher(
              duration: KbMotion.crossFadeOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: entries.isEmpty
                  ? loading && conversations.isEmpty
                        ? Padding(
                            key: const ValueKey('agent-history-skeleton'),
                            padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                            child: KbSkeleton(
                              enabled: true,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  for (var i = 0; i < 5; i++) ...<Widget>[
                                    Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 9,
                                      ),
                                      child: Row(
                                        children: <Widget>[
                                          Expanded(
                                            child: Text(
                                              i.isEven
                                                  ? '历史对话标题占位长度参考'
                                                  : '简短历史对话标题',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: kb.uiTextStyle(
                                                fontSize: isTouch ? 13.5 : 12.5,
                                                color: kb.ink,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 8),
                                          Text(
                                            '10m',
                                            style: kb.uiTextStyle(
                                              fontSize: 11,
                                              color: kb.fgFaint,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          )
                        : Padding(
                            key: const ValueKey('agent-history-empty'),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 20,
                            ),
                            child: Align(
                              alignment: Alignment.topLeft,
                              child: Text(
                                searching ? '没有匹配的会话' : '暂无历史会话',
                                style: kb.uiTextStyle(
                                  fontSize: isTouch ? 13 : 12,
                                  color: kb.fgFaint,
                                ),
                              ),
                            ),
                          )
                  : ListView(
                      key: const ValueKey('agent-history-list'),
                      keyboardDismissBehavior: isTouch
                          ? ScrollViewKeyboardDismissBehavior.onDrag
                          : ScrollViewKeyboardDismissBehavior.manual,
                      padding: const EdgeInsets.fromLTRB(8, 2, 8, 12),
                      children: <Widget>[
                        for (final group in groups) ...<Widget>[
                          AgentConversationDateGroupHeader(
                          label: group.label,
                          count: group.items.length,
                          expanded: expandedByDefault
                              ? !collapsedSearchGroups.contains(group.label)
                              : expandedGroups.contains(group.label),
                          onTap: () => onToggleGroup(group.label),
                        ),
                        if (expandedByDefault
                            ? !collapsedSearchGroups.contains(group.label)
                            : expandedGroups.contains(group.label))
                          for (final conversation in group.items)
                            AgentConversationTile(
                              touch: isTouch,
                              conversation: conversation,
                              selected: conversation['id'] == selectedId,
                              onSelect: () {
                                WorkspaceMobileDrawerScope.maybeOf(
                                  context,
                                )?.closeDrawer();
                                onSelectConversation('${conversation['id']}');
                              },
                              onLocateAttention: (target) {
                                WorkspaceMobileDrawerScope.maybeOf(
                                  context,
                                )?.closeDrawer();
                                onLocateAttention(
                                  '${conversation['id']}',
                                  target,
                                );
                              },
                            ),
                      ],
                    ],
                  ),
            ),
          ),
          if (isTouch && (onSchedules != null || onSettings != null))
            SafeArea(
              top: false,
              child: Container(
                key: const ValueKey('agent-touch-drawer-footer'),
                decoration: BoxDecoration(
                  border: Border(
                    top: BorderSide(color: kb.hairline, width: 0.5),
                  ),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                child: Row(
                  children: <Widget>[
                    if (onSchedules != null)
                      Expanded(
                        child: _TouchDrawerFooterButton(
                          key: const ValueKey('agent-sidebar-schedules'),
                          icon: LucideIcons.calendarClock,
                          label: '定时任务',
                          selected: schedulesSelected,
                          onTap: () {
                            WorkspaceMobileDrawerScope.maybeOf(
                              context,
                            )?.closeDrawer();
                            onSchedules!();
                          },
                        ),
                      ),
                    if (onSettings != null)
                      Expanded(
                        child: _TouchDrawerFooterButton(
                          key: const ValueKey('agent-sidebar-settings'),
                          icon: LucideIcons.slidersHorizontal,
                          label: 'Agent 设置',
                          selected: false,
                          onTap: () {
                            WorkspaceMobileDrawerScope.maybeOf(
                              context,
                            )?.closeDrawer();
                            onSettings!();
                          },
                        ),
                      ),
                  ],
                ),
              ),
            )
          else if (!isTouch)
            ?footer,
        ],
      ),
    );
  }
}

class _TouchDrawerFooterButton extends StatelessWidget {
  const _TouchDrawerFooterButton({
    super.key,
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: selected ? kb.well : Colors.transparent,
      borderRadius: kb.borderRadiusFull,
      child: InkWell(
        borderRadius: kb.borderRadiusFull,
        onTap: onTap,
        child: SizedBox(
          height: 44,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Icon(icon, size: 15, color: selected ? kb.amber : kb.ink2),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    color: selected ? kb.ink : kb.ink2,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
