// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Controller allowing [AgentScreen] to scroll directly to a specific task
/// card (e.g. when clicking an attention item in the sidebar) or jump to the
/// latest message.
class AgentMessageStreamController {
  void Function(String taskId)? _onScrollToTask;
  VoidCallback? _onScrollToBottom;

  void scrollToTask(String taskId) => _onScrollToTask?.call(taskId);
  void scrollToBottom() => _onScrollToBottom?.call();

  void _attach({
    required void Function(String taskId) onScrollToTask,
    required VoidCallback onScrollToBottom,
  }) {
    _onScrollToTask = onScrollToTask;
    _onScrollToBottom = onScrollToBottom;
  }

  void _detach() {
    _onScrollToTask = null;
    _onScrollToBottom = null;
  }
}

sealed class _StreamEntry {
  const _StreamEntry(this.id);
  final String id;
}

class _GoalEntry extends _StreamEntry {
  const _GoalEntry(super.id, this.text);
  final String text;
}

class _AssistantEntry extends _StreamEntry {
  const _AssistantEntry(
    super.id,
    this.text, {
    required this.isStreaming,
    this.isProcessNote = false,
  });
  final String text;
  final bool isStreaming;
  final bool isProcessNote;
}

class _TaskEntry extends _StreamEntry {
  const _TaskEntry(super.id, this.taskId, this.task);
  final String taskId;
  final Map<String, dynamic> task;
}

/// Native Flutter scrollable message stream reading directly from
/// [AgentSnapshot] inside a [SelectionArea], with Warm Editorial user bubbles,
/// bubbleless `GptMarkdown` assistant prose, keyed task cards, and smart
/// auto-scroll + 「回到最新」 floating pill.
class AgentMessageStream extends StatefulWidget {
  const AgentMessageStream({
    super.key,
    required this.snapshot,
    required this.taskCardBuilder,
    this.controller,
    this.compact = false,
  });

  final AgentSnapshot snapshot;
  final Widget Function(BuildContext context, Map<String, dynamic> task)
  taskCardBuilder;
  final AgentMessageStreamController? controller;
  final bool compact;

  @override
  State<AgentMessageStream> createState() => _AgentMessageStreamState();
}

class _AgentMessageStreamState extends State<AgentMessageStream> {
  final ScrollController _scrollController = ScrollController();
  final Map<String, GlobalKey> _taskKeys = <String, GlobalKey>{};
  bool _pinnedToBottom = true;
  bool _showJumpToBottom = false;
  int _lastContentDigest = 0;

  @override
  void initState() {
    super.initState();
    _attachController();
    _lastContentDigest = _computeDigest(widget.snapshot);
    WidgetsBinding.instance.addPostFrameCallback((_) => _jumpToBottomNow());
  }

  @override
  void didUpdateWidget(covariant AgentMessageStream oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach();
      _attachController();
    }
    final conversationChanged =
        oldWidget.snapshot.conversation['id'] !=
        widget.snapshot.conversation['id'];
    final digest = _computeDigest(widget.snapshot);
    if (conversationChanged) {
      _taskKeys.clear();
      _pinnedToBottom = true;
      _showJumpToBottom = false;
      _lastContentDigest = digest;
      WidgetsBinding.instance.addPostFrameCallback((_) => _jumpToBottomNow());
    } else if (digest != _lastContentDigest) {
      _lastContentDigest = digest;
      if (_pinnedToBottom) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && _pinnedToBottom) _jumpToBottomNow();
        });
      }
    }
  }

  @override
  void dispose() {
    widget.controller?._detach();
    _scrollController.dispose();
    super.dispose();
  }

  void _attachController() {
    widget.controller?._attach(
      onScrollToTask: _scrollToTask,
      onScrollToBottom: _scrollToBottomSmooth,
    );
  }

  int _computeDigest(AgentSnapshot snapshot) {
    var hash = snapshot.sequence;
    for (final task in snapshot.tasks) {
      hash = Object.hash(
        hash,
        task['id'],
        task['status'],
        task['goal'],
        task['currentMessageId'],
        (task['currentText'] as String?)?.length,
        (task['answer'] as String?)?.length,
        agentList(task['closedMessages']).length,
        agentList(agentMap(task['messageHistory'])['items']).length,
        agentList(task['proposals']).length,
      );
    }
    return hash;
  }

  GlobalKey _keyForTask(String taskId) => _taskKeys.putIfAbsent(
    taskId,
    () => GlobalKey(debugLabel: 'task:$taskId'),
  );

  void _scrollToTask(String taskId) {
    final key = _taskKeys[taskId];
    final targetContext = key?.currentContext;
    if (targetContext == null || !mounted) return;
    _pinnedToBottom = false;
    Scrollable.ensureVisible(
      targetContext,
      duration: KbMotion.panelOf(context),
      curve: KbMotion.curve,
      alignment: 0.2,
    );
  }

  void _jumpToBottomNow() {
    if (!mounted || !_scrollController.hasClients) return;
    final max = _scrollController.position.maxScrollExtent;
    if (max > 0 && (_scrollController.offset - max).abs() > 1) {
      _scrollController.jumpTo(max);
    }
    if (_showJumpToBottom) {
      setState(() => _showJumpToBottom = false);
    }
  }

  void _scrollToBottomSmooth() {
    if (!mounted || !_scrollController.hasClients) return;
    _pinnedToBottom = true;
    final max = _scrollController.position.maxScrollExtent;
    final duration = KbMotion.panelOf(context);
    if (duration == Duration.zero) {
      _scrollController.jumpTo(max);
    } else {
      _scrollController.animateTo(
        max,
        duration: duration,
        curve: KbMotion.curve,
      );
    }
    if (_showJumpToBottom) {
      setState(() => _showJumpToBottom = false);
    }
  }

  bool _handleScrollNotification(ScrollNotification notification) {
    if (notification.depth != 0) return false;
    final metrics = notification.metrics;
    final distanceFromBottom = metrics.maxScrollExtent - metrics.pixels;
    final nearBottom = distanceFromBottom <= 48;
    final showPill = distanceFromBottom > 56 && metrics.maxScrollExtent > 80;
    final userScrolledUp =
        (notification is UserScrollNotification &&
            notification.direction == ScrollDirection.forward) ||
        (notification is ScrollUpdateNotification &&
            (notification.dragDetails != null ||
                (notification.scrollDelta ?? 0) < -1));
    if (nearBottom) {
      _pinnedToBottom = true;
    } else if (userScrolledUp) {
      _pinnedToBottom = false;
    }
    if (showPill != _showJumpToBottom) {
      setState(() => _showJumpToBottom = showPill);
    }
    return false;
  }

  List<_StreamEntry> _buildEntries() {
    final entries = <_StreamEntry>[];
    for (final task in widget.snapshot.tasks) {
      final id = '${task['id']}';
      final running = task['status'] == 'running';
      entries.add(_GoalEntry('goal:$id', '${task['goal'] ?? ''}'));
      final seen = <String>{};
      final closed = <Map<String, dynamic>>[];
      for (final message in <Map<String, dynamic>>[
        ...agentList(agentMap(task['messageHistory'])['items']),
        ...agentList(task['closedMessages']),
      ]) {
        if (message['id'] is String && seen.add(message['id'] as String)) {
          closed.add(message);
        }
      }
      final currentId = task['currentMessageId'];
      final hasCurrent = currentId is String && seen.add(currentId);
      for (var i = 0; i < closed.length; i++) {
        final message = closed[i];
        final isProcessNote = hasCurrent || running || i < closed.length - 1;
        entries.add(
          _AssistantEntry(
            'msg:${message['id']}',
            '${message['text'] ?? ''}',
            isStreaming: false,
            isProcessNote: isProcessNote,
          ),
        );
      }
      if (hasCurrent) {
        entries.add(
          _AssistantEntry(
            'msg:$currentId',
            '${task['currentText'] ?? ''}',
            isStreaming: running,
          ),
        );
      }
      if (seen.isEmpty &&
          task['answer'] is String &&
          (task['answer'] as String).isNotEmpty) {
        entries.add(
          _AssistantEntry(
            'answer:$id',
            task['answer'] as String,
            isStreaming: false,
          ),
        );
      }
      entries.add(_TaskEntry('task:$id', id, task));
    }
    return entries;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final entries = _buildEntries();
    final indexById = <String, int>{
      for (var i = 0; i < entries.length; i++) entries[i].id: i,
    };

    return LayoutBuilder(
      builder: (context, constraints) {
        final contentWidth = constraints.maxWidth.clamp(0.0, 740.0);
        final horizontalPadding = widget.compact ? 14.0 : 20.0;

        return Stack(
          children: <Widget>[
            SelectionArea(
              child: NotificationListener<ScrollNotification>(
                onNotification: _handleScrollNotification,
                child: ListView.custom(
                  key: const ValueKey('agent-message-stream'),
                  controller: _scrollController,
                  padding: EdgeInsets.fromLTRB(
                    horizontalPadding,
                    16,
                    horizontalPadding,
                    64,
                  ),
                  childrenDelegate: SliverChildBuilderDelegate(
                    (context, index) {
                      final entry = entries[index];
                      return KeyedSubtree(
                        key: ValueKey(entry.id),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 740),
                            child: _buildEntry(context, entry, contentWidth),
                          ),
                        ),
                      );
                    },
                    childCount: entries.length,
                    findChildIndexCallback: (key) {
                      if (key is ValueKey<String>) {
                        return indexById[key.value];
                      }
                      return null;
                    },
                  ),
                ),
              ),
            ),
            if (_showJumpToBottom) ...<Widget>[
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                height: 52,
                child: IgnorePointer(
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: <Color>[
                          kb.paper.withValues(alpha: 0),
                          kb.paper.withValues(alpha: 0.94),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                bottom: 12,
                left: 0,
                right: 0,
                child: Center(
                  child: _JumpToLatestPill(onPressed: _scrollToBottomSmooth),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  Widget _buildEntry(
    BuildContext context,
    _StreamEntry entry,
    double contentWidth,
  ) {
    final kb = context.kb;
    return switch (entry) {
      _GoalEntry(:final text) => Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 12),
        child: Align(
          alignment: Alignment.centerRight,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: (contentWidth * 0.82).clamp(180.0, 608.0),
            ),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: kb.subtle,
                border: Border.all(color: kb.line),
                borderRadius: kb.borderRadiusSurface,
              ),
              child: Text(
                text,
                style: kb.uiTextStyle(
                  fontSize: widget.compact ? 13.5 : 14.5,
                  height: 1.62,
                  color: kb.fg,
                ),
              ),
            ),
          ),
        ),
      ),
      _AssistantEntry(:final text, :final isStreaming, :final isProcessNote) =>
        Padding(
          padding: EdgeInsets.only(
            top: isProcessNote ? 2 : 6,
            bottom: isProcessNote ? 6 : 10,
          ),
          child: Align(
            alignment: Alignment.centerLeft,
            child: isProcessNote
                ? Container(
                    padding: const EdgeInsets.only(left: 10),
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(color: kb.lineStrong, width: 2),
                      ),
                    ),
                    child: AgentMarkdownView(
                      data: text,
                      isStreaming: false,
                      compact: true,
                      muted: true,
                    ),
                  )
                : AgentMarkdownView(
                    data: text,
                    isStreaming: isStreaming,
                    compact: widget.compact,
                  ),
          ),
        ),
      _TaskEntry(:final taskId, :final task) => Padding(
        padding: const EdgeInsets.only(top: 4, bottom: 14),
        child: KeyedSubtree(
          key: _keyForTask(taskId),
          child: widget.taskCardBuilder(context, task),
        ),
      ),
    };
  }
}

class _JumpToLatestPill extends StatefulWidget {
  const _JumpToLatestPill({required this.onPressed});

  final VoidCallback onPressed;

  @override
  State<_JumpToLatestPill> createState() => _JumpToLatestPillState();
}

class _JumpToLatestPillState extends State<_JumpToLatestPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: widget.onPressed,
          child: Container(
            key: const ValueKey('agent-jump-to-latest'),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: _hovered ? kb.surface : kb.overlay,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: kb.lineStrong),
              boxShadow: kb.shadowOverlay,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(LucideIcons.arrowDown, size: 13, color: kb.fgMuted),
                const SizedBox(width: 5),
                Text(
                  '回到最新',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w500,
                    color: kb.fg,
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
