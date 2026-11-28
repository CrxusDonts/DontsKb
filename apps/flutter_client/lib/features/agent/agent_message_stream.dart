// Shares Flutter Material primitives with workspace screens.
import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_task_card.dart';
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
  const _GoalEntry(
    super.id,
    this.text, {
    this.taskId,
    this.sourceRef,
    this.isActiveTask = false,
    this.pending = false,
    this.failed = false,
    this.waiting = false,
    this.failedDuringTurn = false,
  });
  final bool pending;
  final bool failed;
  final bool waiting;
  final bool failedDuringTurn;
  final String text;
  final String? taskId;
  final Map<String, dynamic>? sourceRef;
  final bool isActiveTask;
}

class _AssistantEntry extends _StreamEntry {
  const _AssistantEntry(
    super.id,
    this.text, {
    required this.isStreaming,
    this.isProcessNote = false,
    this.messageKind,
    this.references = const [],
  });
  final String text;
  final bool isStreaming;
  final bool isProcessNote;
  final String? messageKind;
  final List<Map<String, dynamic>> references;
}

class _TaskEntry extends _StreamEntry {
  const _TaskEntry(
    super.id,
    this.taskId,
    this.task, {
    this.hasAnswerFollowing = false,
  });
  final String taskId;
  final Map<String, dynamic> task;
  final bool hasAnswerFollowing;
}

class _TaskFooterEntry extends _StreamEntry {
  const _TaskFooterEntry(super.id, this.taskId, this.task);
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
    this.onOpenWorkRef,
    this.onSelectTargetRef,
  });

  final AgentSnapshot snapshot;
  final Widget Function(BuildContext context, Map<String, dynamic> task)
  taskCardBuilder;
  final AgentMessageStreamController? controller;
  final bool compact;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;
  final void Function(
    Map<String, dynamic> ref,
    String title,
    String? versionLabel,
  )?
  onSelectTargetRef;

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
    for (final message in snapshot.messages) {
      hash = Object.hash(
        hash,
        message['id'],
        message['role'],
        message['kind'],
        message['linkedTaskId'],
        (message['content'] as String?)?.length,
        agentList(message['references']).length,
      );
    }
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
        agentList(task['deliveries']).length,
        agentMap(task['sourceRef'])['title'],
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
    final showPill = distanceFromBottom > 140 && metrics.maxScrollExtent > 140;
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
    final linkedTriggerIds = <String>{
      for (final task in widget.snapshot.tasks)
        if (task['triggerMessageId'] is String &&
            (task['triggerMessageId'] as String).isNotEmpty)
          task['triggerMessageId'] as String,
    };

    final timeline =
        <
          ({
            int timestampMicros,
            int bucket,
            int index,
            Map<String, dynamic>? task,
            Map<String, dynamic>? message,
          })
        >[];

    int parseTimestamp(Object? raw) {
      if (raw is! String || raw.isEmpty) return 0;
      return DateTime.tryParse(raw)?.microsecondsSinceEpoch ?? 0;
    }

    for (var i = 0; i < widget.snapshot.tasks.length; i++) {
      final task = widget.snapshot.tasks[i];
      timeline.add((
        timestampMicros: parseTimestamp(task['createdAt']),
        bucket: 0,
        index: i,
        task: task,
        message: null,
      ));
    }

    for (var i = 0; i < widget.snapshot.messages.length; i++) {
      final message = widget.snapshot.messages[i];
      final linkedTaskId = message['linkedTaskId'];
      final id = message['id'];
      final isLinked =
          (linkedTaskId is String &&
              widget.snapshot.tasks.any(
                (task) => task['id'] == linkedTaskId,
              )) ||
          (id is String && linkedTriggerIds.contains(id));
      if (isLinked) continue;
      timeline.add((
        timestampMicros: parseTimestamp(message['createdAt']),
        bucket: 1,
        index: i,
        task: null,
        message: message,
      ));
    }

    timeline.sort((a, b) {
      final timeCmp = a.timestampMicros.compareTo(b.timestampMicros);
      if (timeCmp != 0) return timeCmp;
      final bucketCmp = a.bucket.compareTo(b.bucket);
      if (bucketCmp != 0) return bucketCmp;
      return a.index.compareTo(b.index);
    });

    final entries = <_StreamEntry>[];
    for (final item in timeline) {
      if (item.message case final message?) {
        final msgId = '${message['id'] ?? item.index}';
        final content = '${message['content'] ?? ''}';
        if (message['role'] == 'user') {
          final isFailed =
              message['_localFailed'] == true ||
              message['turnStatus'] == 'failed';
          final isWaiting = message['_localQueued'] == true;
          final isPending =
              message['_localPending'] == true ||
              message['turnStatus'] == 'queued' ||
              isFailed;
          entries.add(
            _GoalEntry(
              'cmsg:$msgId',
              content,
              pending: isPending,
              failed: isFailed,
              waiting: isWaiting,
              failedDuringTurn: message['turnStatus'] == 'failed',
            ),
          );
        } else {
          entries.add(
            _AssistantEntry(
              'cmsg:$msgId',
              content,
              isStreaming: false,
              messageKind: message['kind'] as String?,
              references: agentList(message['references']),
            ),
          );
        }
        continue;
      }

      final task = item.task!;
      final id = '${task['id']}';
      final status = task['status'];
      final running = status == 'running';
      final waitingConfirmation =
          status == 'waiting_confirmation' &&
          agentList(task['proposals'])
              .any((proposal) => proposal['status'] == 'pending');
      final isActive = const {
        'queued',
        'running',
        'stopping',
        'waiting_confirmation',
      }.contains(status);
      final sourceRef = agentMap(task['sourceRef']);
      // Step 1: User Goal Bubble.
      entries.add(
        _GoalEntry(
          'goal:$id',
          '${task['goal'] ?? ''}',
          taskId: id,
          sourceRef: sourceRef.isEmpty ? null : sourceRef,
          isActiveTask: isActive,
        ),
      );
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
      final processNotes = <Map<String, dynamic>>[];
      Map<String, dynamic>? finalClosedAnswer;
      for (var i = 0; i < closed.length; i++) {
        final message = closed[i];
        final isProcessNote =
            hasCurrent ||
            running ||
            waitingConfirmation ||
            i < closed.length - 1;
        if (isProcessNote) {
          processNotes.add(message);
        } else {
          finalClosedAnswer = message;
        }
      }
      final answerText = task['answer'];
      final hasStandaloneAnswer =
          seen.isEmpty && answerText is String && answerText.isNotEmpty;
      final hasFinalAnswer =
          finalClosedAnswer != null || hasCurrent || hasStandaloneAnswer;

      // Step 2: Process & Thought Flow (interim notes + execution timeline,
      // interactive ASK/proposal cards, deliverables, and gap/resume banners).
      for (final message in processNotes) {
        entries.add(
          _AssistantEntry(
            'msg:${message['id']}',
            '${message['text'] ?? ''}',
            isStreaming: false,
            isProcessNote: true,
          ),
        );
      }
      entries.add(
        _TaskEntry('task:$id', id, task, hasAnswerFollowing: hasFinalAnswer),
      );

      // Step 3: Final Assistant Markdown Response -> quiet answer footer.
      if (finalClosedAnswer != null) {
        entries.add(
          _AssistantEntry(
            'msg:${finalClosedAnswer['id']}',
            '${finalClosedAnswer['text'] ?? ''}',
            isStreaming: false,
          ),
        );
      } else if (hasCurrent) {
        entries.add(
          _AssistantEntry(
            'msg:$currentId',
            '${task['currentText'] ?? ''}',
            isStreaming: running,
          ),
        );
      } else if (hasStandaloneAnswer) {
        entries.add(
          _AssistantEntry('answer:$id', answerText, isStreaming: false),
        );
      }
      entries.add(_TaskFooterEntry('footer:$id', id, task));
    }
    return entries;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final entries = _buildEntries();
    final hasActiveTask = widget.snapshot.tasks.any(
      (task) => const {
        'running',
        'stopping',
        'waiting_confirmation',
      }.contains(task['status']),
    );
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
                    132,
                  ),
                  childrenDelegate: SliverChildBuilderDelegate(
                    (context, index) {
                      final entry = entries[index];
                      return KeyedSubtree(
                        key: ValueKey(entry.id),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 740),
                            child: _buildEntry(
                              context,
                              entry,
                              contentWidth,
                              isLastEntry: index == entries.length - 1,
                              hasActiveTask: hasActiveTask,
                            ),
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
                height: 60,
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
                bottom: 14,
                left: 0,
                right: 0,
                child: IgnorePointer(
                  ignoring: !_showJumpToBottom,
                  child: Center(
                    child: _JumpToLatestPill(onPressed: _scrollToBottomSmooth),
                  ),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  ({String title, String? versionLabel}) _describeWorkRef(
    Map<String, dynamic> ref,
  ) {
    final type = ref['refType'];
    final version = switch (type) {
      'output' when ref['version'] is int => 'v${ref['version']}',
      'document' || 'capture'
          when ref['revision'] is int && (ref['revision'] as int) > 0 =>
        'r${ref['revision']}',
      _ => null,
    };
    final key = agentWorkRefKey(ref);
    if (key != null) {
      for (final summary in widget.snapshot.visibleRefs) {
        if (agentWorkRefKey(agentMap(summary['ref'])) == key) {
          final title = '${summary['title'] ?? ''}'.trim();
          if (title.isNotEmpty) {
            return (
              title: title,
              versionLabel: (summary['versionLabel'] as String?) ?? version,
            );
          }
        }
      }
    }
    if (type == 'output') {
      for (final task in widget.snapshot.tasks) {
        if (task['id'] != ref['sourceTaskId']) continue;
        for (final output in agentList(task['workspaceOutputs'])) {
          if (output['id'] == ref['outputId'] &&
              (output['version'] ?? 1) == ref['version']) {
            final name = '${output['fileName'] ?? ''}'.trim();
            if (name.isNotEmpty) return (title: name, versionLabel: version);
          }
        }
      }
      final path = ref['relativePath'];
      if (path is String && path.isNotEmpty) {
        return (title: path.split('/').last, versionLabel: version);
      }
      return (title: '产物文件', versionLabel: version);
    }
    if (type == 'material') {
      for (final task in widget.snapshot.tasks) {
        for (final material in agentList(task['materials'])) {
          if (material['id'] == ref['materialId']) {
            final title = '${material['title'] ?? ''}'.trim();
            if (title.isNotEmpty) {
              final rev = material['revision'] is int
                  ? 'r${material['revision']}'
                  : null;
              return (title: title, versionLabel: rev);
            }
          }
        }
      }
      return (title: '参考材料', versionLabel: null);
    }
    if (type == 'proposal') {
      for (final task in widget.snapshot.tasks) {
        for (final proposal in agentList(task['proposals'])) {
          if (proposal['id'] == ref['proposalId']) {
            final summary = '${proposal['summary'] ?? ''}'.trim();
            if (summary.isNotEmpty) {
              return (title: summary, versionLabel: null);
            }
          }
        }
      }
      return (title: '待确认提案', versionLabel: null);
    }
    if (type == 'document') {
      return (title: '知识库文章', versionLabel: version);
    }
    if (type == 'capture') {
      return (title: '收集卡片', versionLabel: version);
    }
    if (type == 'task') {
      for (final task in widget.snapshot.tasks) {
        if (task['id'] == ref['taskId']) {
          final goal = '${task['goal'] ?? ''}'.trim();
          if (goal.isNotEmpty) {
            final preview = goal.length > 24
                ? '${goal.substring(0, 24)}…'
                : goal;
            return (
              title: preview,
              versionLabel: 'r${ref['goalRevision'] ?? 1}',
            );
          }
        }
      }
      return (title: '关联任务', versionLabel: null);
    }
    return (title: '引用对象', versionLabel: null);
  }

  Widget _buildEntry(
    BuildContext context,
    _StreamEntry entry,
    double contentWidth, {
    bool isLastEntry = false,
    bool hasActiveTask = false,
  }) {
    final kb = context.kb;
    return switch (entry) {
      _GoalEntry(
        :final text,
        :final taskId,
        :final sourceRef,
        :final isActiveTask,
        :final pending,
        :final failed,
        :final waiting,
        :final failedDuringTurn,
      ) =>
        Padding(
          padding: const EdgeInsets.only(top: 12, bottom: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Align(
                alignment: Alignment.centerRight,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    if (failed)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text(
                          failedDuringTurn ? '处理失败' : '发送失败',
                          style: kb.uiTextStyle(fontSize: 11, color: kb.danger),
                        ),
                      ),
                    if (sourceRef != null &&
                        agentMap(sourceRef['ref']).isNotEmpty) ...<Widget>[
                      ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: (contentWidth * 0.82).clamp(180.0, 608.0),
                        ),
                        child: _SourceRefBadgePill(
                          key: taskId == null
                              ? null
                              : ValueKey('agent-source-ref-badge-$taskId'),
                          title: '${sourceRef['title'] ?? '引用对象'}',
                          versionLabel: sourceRef['versionLabel'] as String?,
                          active: isActiveTask,
                          onTap: widget.onOpenWorkRef == null
                              ? null
                              : () => widget.onOpenWorkRef!(
                                  agentMap(sourceRef['ref']),
                                ),
                        ),
                      ),
                      const SizedBox(height: 6),
                    ],
                    _UserGoalBubble(
                      text: text,
                      compact: widget.compact,
                      maxBubbleWidth: (contentWidth * 0.82).clamp(180.0, 608.0),
                      allowCopy: !pending && text.trim().isNotEmpty,
                    ),
                    if (!failed && waiting)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Semantics(
                          label: '等待发送',
                          child: Tooltip(
                            message: '等待发送',
                            child: Icon(
                              LucideIcons.clock,
                              size: 13,
                              color: kb.fgFaint,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (pending &&
                  !failed &&
                  !waiting &&
                  !hasActiveTask &&
                  isLastEntry)
                const Padding(
                  padding: EdgeInsets.only(top: 8),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: AgentPresenceSpark(),
                  ),
                ),
            ],
          ),
        ),
      _AssistantEntry(
        :final text,
        :final isStreaming,
        :final isProcessNote,
        :final messageKind,
        :final references,
      ) =>
        Padding(
          padding: EdgeInsets.only(
            top: isProcessNote ? 2 : 6,
            bottom: isProcessNote ? 6 : 6,
          ),
          child: Align(
            alignment: Alignment.centerLeft,
            child: isProcessNote
                ? Container(
                    padding: const EdgeInsets.only(left: 11),
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(color: kb.line, width: 1),
                      ),
                    ),
                    child: AgentMarkdownView(
                      data: text,
                      isStreaming: false,
                      compact: true,
                      muted: true,
                    ),
                  )
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      AgentMarkdownView(
                        data: text,
                        isStreaming: isStreaming,
                        compact: widget.compact,
                      ),
                      if (references.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: <Widget>[
                            for (final ref in references)
                              Builder(
                                builder: (context) {
                                  final info = _describeWorkRef(ref);
                                  final isClarification =
                                      messageKind == 'clarification';
                                  return _MessageWorkRefPill(
                                    ref: ref,
                                    title: info.title,
                                    versionLabel: info.versionLabel,
                                    emphasizeSelection: isClarification,
                                    onTap:
                                        isClarification &&
                                            widget.onSelectTargetRef != null
                                        ? () => widget.onSelectTargetRef!(
                                            ref,
                                            info.title,
                                            info.versionLabel,
                                          )
                                        : widget.onOpenWorkRef == null
                                        ? null
                                        : () => widget.onOpenWorkRef!(ref),
                                  );
                                },
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
          ),
        ),
      _TaskEntry(:final taskId, :final task, :final hasAnswerFollowing) =>
        Padding(
          padding: EdgeInsets.only(top: 2, bottom: hasAnswerFollowing ? 8 : 6),
          child: AgentStreamTaskLayoutScope(
            deferAnswerFooter: true,
            child: KeyedSubtree(
              key: _keyForTask(taskId),
              child: widget.taskCardBuilder(context, task),
            ),
          ),
        ),
      _TaskFooterEntry(:final task) => Builder(
        builder: (context) {
          final card = widget.taskCardBuilder(context, task);
          final materials = agentList(task['materials']);
          if (card is! AgentTaskCard ||
              (card.completedAnswerActions == null && materials.isEmpty)) {
            return const SizedBox(height: 10);
          }
          return Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: AgentTaskAnswerFooter(
              completedAnswerActions: card.completedAnswerActions,
              materials: materials,
              onShowMaterial: card.onShowMaterial,
            ),
          );
        },
      ),
    };
  }
}

class _UserGoalBubble extends StatefulWidget {
  const _UserGoalBubble({
    required this.text,
    required this.compact,
    required this.maxBubbleWidth,
    required this.allowCopy,
  });

  final String text;
  final bool compact;
  final double maxBubbleWidth;
  final bool allowCopy;

  @override
  State<_UserGoalBubble> createState() => _UserGoalBubbleState();
}

class _UserGoalBubbleState extends State<_UserGoalBubble> {
  bool _hovered = false;
  bool _copied = false;
  Timer? _copiedResetTimer;

  @override
  void dispose() {
    _copiedResetTimer?.cancel();
    super.dispose();
  }

  Future<void> _copy() async {
    try {
      await Clipboard.setData(ClipboardData(text: widget.text));
      if (!mounted) return;
      _copiedResetTimer?.cancel();
      setState(() => _copied = true);
      _copiedResetTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) setState(() => _copied = false);
      });
    } on PlatformException {
      // Clipboard errors stay silent inside passive user bubbles.
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final showCopy = widget.allowCopy && (_hovered || _copied);
    final bubble = ConstrainedBox(
      constraints: BoxConstraints(maxWidth: widget.maxBubbleWidth),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
        decoration: BoxDecoration(
          color: kb.subtle,
          borderRadius: BorderRadius.circular(20),
        ),
        child: Text(
          widget.text,
          style: kb.uiTextStyle(
            fontSize: widget.compact ? 13.5 : 14.5,
            height: 1.62,
            color: kb.fg,
          ),
        ),
      ),
    );

    if (!widget.allowCopy) return bubble;

    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          AnimatedOpacity(
            opacity: showCopy ? 1 : 0,
            duration: KbMotion.fastOf(context),
            child: IgnorePointer(
              ignoring: !showCopy,
              child: Tooltip(
                message: _copied ? '已复制' : '复制内容',
                child: InkWell(
                  borderRadius: kb.borderRadiusControl,
                  onTap: _copy,
                  child: Padding(
                    padding: const EdgeInsets.all(6),
                    child: Icon(
                      _copied ? LucideIcons.check : LucideIcons.copy,
                      size: 13.5,
                      color: _copied ? kb.success : kb.fgFaint,
                    ),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 4),
          Flexible(child: bubble),
        ],
      ),
    );
  }
}

class _SourceRefBadgePill extends StatefulWidget {
  const _SourceRefBadgePill({
    super.key,
    required this.title,
    this.versionLabel,
    required this.active,
    this.onTap,
  });

  final String title;
  final String? versionLabel;
  final bool active;
  final VoidCallback? onTap;

  @override
  State<_SourceRefBadgePill> createState() => _SourceRefBadgePillState();
}

class _SourceRefBadgePillState extends State<_SourceRefBadgePill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final version = widget.versionLabel?.trim() ?? '';
    final prefix = widget.active ? '正在修改' : '基于';
    final label = '$prefix《${widget.title}》$version';
    final interactive = widget.onTap != null;

    final pill = AnimatedContainer(
      duration: KbMotion.fastOf(context),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4.5),
      decoration: BoxDecoration(
        color: widget.active
            ? (_hovered && interactive
                  ? kb.accentSoft
                  : kb.accentSoft.withValues(alpha: 0.85))
            : (_hovered && interactive
                  ? kb.subtle
                  : kb.subtle.withValues(alpha: 0.78)),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(
            LucideIcons.gitBranch,
            size: 12,
            color: widget.active ? kb.accent : kb.fgMuted,
          ),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w500,
                color: widget.active ? kb.accentFg : kb.fg,
              ),
            ),
          ),
          if (interactive) ...<Widget>[
            const SizedBox(width: 4),
            Icon(
              LucideIcons.arrowUpRight,
              size: 11.5,
              color: widget.active ? kb.accentFg : kb.fgMuted,
            ),
          ],
        ],
      ),
    );

    if (!interactive) return pill;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(999),
        child: InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: widget.onTap,
          child: pill,
        ),
      ),
    );
  }
}

class _MessageWorkRefPill extends StatefulWidget {
  const _MessageWorkRefPill({
    required this.ref,
    required this.title,
    this.versionLabel,
    this.emphasizeSelection = false,
    this.onTap,
  });

  final Map<String, dynamic> ref;
  final String title;
  final String? versionLabel;
  final bool emphasizeSelection;
  final VoidCallback? onTap;

  @override
  State<_MessageWorkRefPill> createState() => _MessageWorkRefPillState();
}

class _MessageWorkRefPillState extends State<_MessageWorkRefPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final type = widget.ref['refType'];
    final icon = switch (type) {
      'output' => LucideIcons.fileOutput,
      'document' => LucideIcons.fileText,
      'material' => LucideIcons.bookOpen,
      'proposal' => LucideIcons.fileDiff,
      'capture' => LucideIcons.inbox,
      _ => LucideIcons.link2,
    };
    final version = widget.versionLabel?.trim() ?? '';
    final label = widget.emphasizeSelection
        ? '修改《${widget.title}》$version'
        : '《${widget.title}》$version';
    final interactive = widget.onTap != null;
    final bg = widget.emphasizeSelection
        ? (_hovered ? kb.accentSoft : kb.accentSoft.withValues(alpha: 0.85))
        : (_hovered ? kb.subtle : kb.surface);
    final fg = widget.emphasizeSelection ? kb.accentFg : kb.fg;

    final chip = Container(
      constraints: const BoxConstraints(maxWidth: 280),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusControl,
        boxShadow: widget.emphasizeSelection ? null : kb.shadowCard,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(
            icon,
            size: 12.5,
            color: widget.emphasizeSelection ? kb.accent : kb.fgMuted,
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: fg,
              ),
            ),
          ),
        ],
      ),
    );

    if (!interactive) return chip;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusControl,
        child: InkWell(
          borderRadius: kb.borderRadiusControl,
          onTap: widget.onTap,
          child: chip,
        ),
      ),
    );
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
