// Shares Flutter Material InkWell/TextField semantics with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_conversation_list_items.dart';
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
    this.loading = false,
    this.onSchedules,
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
  final bool loading;
  final VoidCallback? onSchedules;
  final bool schedulesSelected;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final query = searchController.text;
    final searching = query.isNotEmpty;
    final expandedByDefault = searching || fullHistory;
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
          ?header,
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 10, 10, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                TextButton.icon(
                  style: TextButton.styleFrom(
                    alignment: Alignment.centerLeft,
                    foregroundColor: kb.ink,
                    shape: const StadiumBorder(),
                  ),
                  icon: Icon(LucideIcons.squarePen, size: 15, color: kb.ink2),
                  onPressed: () {
                    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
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
                      WorkspaceMobileDrawerScope.maybeOf(context)
                          ?.closeDrawer();
                      onSchedules!();
                    },
                    icon: Icon(
                      LucideIcons.calendarClock,
                      size: 16,
                      color: schedulesSelected ? kb.amber : kb.ink2,
                    ),
                    label: const Text('定时任务'),
                  ),
                if (conversations.isNotEmpty || searching) ...<Widget>[
                  const SizedBox(height: 8),
                  AgentConversationSearchField(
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
                    child: loading && conversations.isEmpty
                        ? const Align(
                            alignment: Alignment.topLeft,
                            child: KbLoadingStatus('正在读取历史会话'),
                          )
                        : Text(
                            searching ? '没有匹配的会话' : '暂无历史会话',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgFaint,
                            ),
                          ),
                  )
                : ListView(
                    keyboardDismissBehavior: fullHistory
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
                              touch: fullHistory,
                              conversation: conversation,
                              selected: conversation['id'] == selectedId,
                              onSelect: () {
                                WorkspaceMobileDrawerScope.maybeOf(context)
                                    ?.closeDrawer();
                                onSelectConversation('${conversation['id']}');
                              },
                              onLocateAttention: (target) {
                                WorkspaceMobileDrawerScope.maybeOf(context)
                                    ?.closeDrawer();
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
          ?footer,
        ],
      ),
    );
  }
}
