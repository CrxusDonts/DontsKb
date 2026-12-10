import 'dart:async';

import 'package:flutter/foundation.dart' show ValueListenable;
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_memory_update_pill.dart';
import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
import 'agent_thread_entries.dart';
import 'agent_thread_support.dart';
import 'agent_thread_widgets.dart';
import 'agent_timeline_read.dart';
import 'agent_transcript.dart';

/// Controller allowing [AgentScreen] to scroll directly to a specific task
/// card (e.g. when clicking an attention item in the sidebar) or jump to the
/// latest message.
class AgentThreadController {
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

/// Native Flutter scrollable message stream reading directly from
/// [AgentSnapshot] inside a [SelectionArea], with Native `well` user bubbles,
/// bubbleless `GptMarkdown` assistant prose, keyed task cards, and a separate
/// jump-to-latest control below the scrolling transcript.
class AgentThreadView extends StatefulWidget {
  const AgentThreadView({
    super.key,
    required this.snapshot,
    required this.runBuilder,
    this.controller,
    this.taskStreamFor,
    this.compact = false,
    this.maxContentWidth = 768.0,
    this.onOpenWorkRef,
    this.onOpenWorkspaceOutput,
    this.onOpenSentReference,
    this.onShowMaterial,
    this.onScheduledTask,
    this.onFork,
    this.forkEnabled = true,
    this.onRetryLocalMessage,
    this.onEditLocalMessage,
    this.onDiscardLocalMessage,
    this.hasPendingSubmission = false,
    this.editingTaskId,
    this.onEditLatestTask,
    this.onOpenSettings,
    this.onRevokeMemory,
    this.onOpenMemorySettings,
  });

  final AgentSnapshot snapshot;
  final Widget Function(
    BuildContext context,
    Map<String, dynamic> task,
    Widget? answer,
    Widget? menu,
  )
  runBuilder;
  final AgentThreadController? controller;
  final ValueListenable<AgentTaskStreamState> Function(String taskId)?
  taskStreamFor;
  final bool compact;
  final double maxContentWidth;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef,
      onOpenSentReference,
      onShowMaterial;
  final void Function(String taskId, Map<String, dynamic> output)?
  onOpenWorkspaceOutput;
  final ValueChanged<AgentForkAnchor>? onFork;
  final bool forkEnabled;
  final ValueChanged<String>? onScheduledTask;
  final ValueChanged<String>? onRetryLocalMessage;
  final ValueChanged<String>? onEditLocalMessage;
  final ValueChanged<String>? onDiscardLocalMessage;
  final bool hasPendingSubmission;
  final String? editingTaskId;
  final ValueChanged<Map<String, dynamic>>? onEditLatestTask;
  final VoidCallback? onOpenSettings;
  final AgentMemoryRevokeCallback? onRevokeMemory;
  final VoidCallback? onOpenMemorySettings;

  @override
  State<AgentThreadView> createState() => _AgentThreadViewState();
}

class _AgentThreadViewState extends State<AgentThreadView> {
  final ScrollController _scrollController = ScrollController();
  final Map<String, GlobalKey> _taskKeys = <String, GlobalKey>{};
  bool _pinnedToBottom = true;
  bool _holdingReadingPosition = false;
  bool _showJumpToBottom = false;
  bool _jumpVisibilityScheduled = false;
  AgentSnapshot? _indexedSnapshot;
  AgentThreadWorkRefIndex? _workRefIndex;
  List<AgentStreamEntry> _lastEntries = const [];
  int _scrollToTaskToken = 0;

  @override
  void initState() {
    super.initState();
    _attachController();
    WidgetsBinding.instance.addPostFrameCallback((_) => _jumpToBottomNow());
  }

  @override
  void didUpdateWidget(covariant AgentThreadView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach();
      _attachController();
    }
    final conversationChanged =
        oldWidget.snapshot.conversation['id'] !=
        widget.snapshot.conversation['id'];
    if (conversationChanged) {
      _taskKeys.clear();
      _pinnedToBottom = true;
      _holdingReadingPosition = false;
      _showJumpToBottom = false;
      WidgetsBinding.instance.addPostFrameCallback((_) => _jumpToBottomNow());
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

  GlobalKey _keyForTask(String taskId) => _taskKeys.putIfAbsent(
    taskId,
    () => GlobalKey(debugLabel: 'task:$taskId'),
  );

  void _scrollToTask(String taskId) {
    if (!mounted) return;
    _scrollToTaskToken++;
    final token = _scrollToTaskToken;
    _pinnedToBottom = false;
    _holdingReadingPosition = false;
    final key = _taskKeys[taskId];
    final targetContext = key?.currentContext;
    if (targetContext != null) {
      Scrollable.ensureVisible(
        targetContext,
        duration: KbMotion.panelOf(context),
        curve: KbMotion.curve,
        alignment: 0.2,
      );
      return;
    }
    if (!_scrollController.hasClients || _lastEntries.isEmpty) return;
    final targetIndex = _lastEntries.indexWhere(
      (entry) =>
          (entry is AgentRunTurn && entry.task['id'] == taskId) ||
          (entry is AgentStreamGoal && entry.taskId == taskId),
    );
    if (targetIndex < 0) return;
    final total = _lastEntries.length;
    final max = _scrollController.position.maxScrollExtent;
    final ratio = total <= 1 ? 0.0 : targetIndex / (total - 1);
    _scrollController.jumpTo((max * ratio).clamp(0.0, max));
    _settleScrollToTask(taskId, targetIndex, token, remainingAttempts: 4);
  }

  void _settleScrollToTask(
    String taskId,
    int targetIndex,
    int token, {
    required int remainingAttempts,
  }) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || token != _scrollToTaskToken) return;
      final targetContext = _taskKeys[taskId]?.currentContext;
      if (targetContext != null) {
        Scrollable.ensureVisible(
          targetContext,
          duration: KbMotion.panelOf(context),
          curve: KbMotion.curve,
          alignment: 0.2,
        );
        return;
      }
      if (remainingAttempts <= 0 || !_scrollController.hasClients) return;
      var minMounted = -1;
      var maxMounted = -1;
      for (var i = 0; i < _lastEntries.length; i++) {
        final entry = _lastEntries[i];
        if (entry is AgentRunTurn) {
          final id = entry.task['id'] as String?;
          if (id != null && _taskKeys[id]?.currentContext != null) {
            if (minMounted < 0) minMounted = i;
            maxMounted = i;
          }
        }
      }
      final pos = _scrollController.position;
      final viewport = pos.viewportDimension;
      double nextOffset = pos.pixels;
      if (minMounted >= 0 && targetIndex < minMounted) {
        nextOffset = (pos.pixels - viewport * 0.85).clamp(
          pos.minScrollExtent,
          pos.maxScrollExtent,
        );
      } else if (maxMounted >= 0 && targetIndex > maxMounted) {
        nextOffset = (pos.pixels + viewport * 0.85).clamp(
          pos.minScrollExtent,
          pos.maxScrollExtent,
        );
      } else {
        return;
      }
      if ((nextOffset - pos.pixels).abs() < 1) return;
      _scrollController.jumpTo(nextOffset);
      _settleScrollToTask(
        taskId,
        targetIndex,
        token,
        remainingAttempts: remainingAttempts - 1,
      );
    });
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
    _holdingReadingPosition = false;
    _pinnedToBottom = true;
    final max = _scrollController.position.maxScrollExtent;
    final duration = KbMotion.panelOf(context);
    if (duration == Duration.zero) {
      _scrollController.jumpTo(max);
    } else {
      unawaited(
        _scrollController
            .animateTo(max, duration: duration, curve: KbMotion.curve)
            .then((_) {
              if (_pinnedToBottom) _jumpToBottomNow();
            }),
      );
    }
    if (_showJumpToBottom) {
      setState(() => _showJumpToBottom = false);
    }
  }

  bool _handleStreamNotification(Notification notification) {
    if (notification is AgentTimelineRead) {
      _pinnedToBottom = false;
      _holdingReadingPosition = true;
    }
    if (notification is ScrollNotification) {
      return _handleScrollNotification(notification);
    }
    if (notification is ScrollMetricsNotification && notification.depth == 0) {
      _scheduleJumpVisibility(notification.metrics);
    }
    return false;
  }

  bool _handleScrollNotification(ScrollNotification notification) {
    if (notification.depth != 0) return false;
    final metrics = notification.metrics;
    if (notification is ScrollStartNotification) {
      _holdingReadingPosition = false;
    }
    final movingUp =
        (notification is UserScrollNotification &&
            notification.direction == ScrollDirection.forward) ||
        (notification is ScrollUpdateNotification &&
            !metrics.outOfRange &&
            (notification.scrollDelta ?? 0) < 0);
    if (movingUp) {
      _pinnedToBottom = false;
    } else if (!_holdingReadingPosition &&
        !metrics.outOfRange &&
        _isAtBottom(metrics) &&
        (notification is ScrollUpdateNotification ||
            notification is ScrollEndNotification)) {
      _pinnedToBottom = true;
    }
    _scheduleJumpVisibility(metrics);
    return false;
  }

  void _scheduleJumpVisibility(ScrollMetrics metrics) {
    if (_jumpVisibilityScheduled ||
        _showJumpFor(metrics) == _showJumpToBottom) {
      return;
    }
    _jumpVisibilityScheduled = true;
    WidgetsBinding.instance.endOfFrame.then((_) {
      _jumpVisibilityScheduled = false;
      if (!mounted || !_scrollController.hasClients) return;
      final show = _showJumpFor(_scrollController.position);
      if (_showJumpToBottom != show) setState(() => _showJumpToBottom = show);
    });
  }

  static bool _isAtBottom(ScrollMetrics metrics) => metrics.extentAfter <= 1;

  bool _showJumpFor(ScrollMetrics metrics) =>
      !_pinnedToBottom && !_isAtBottom(metrics);

  AgentThreadWorkRefIndex get _refIndex {
    final snap = widget.snapshot;
    if (!identical(_indexedSnapshot, snap) || _workRefIndex == null) {
      _indexedSnapshot = snap;
      _workRefIndex = AgentThreadWorkRefIndex.fromSnapshot(snap);
    }
    return _workRefIndex!;
  }

  @override
  Widget build(BuildContext context) {
    final entries = agentTranscript(widget.snapshot);
    _lastEntries = entries;
    final hasActiveTask = widget.snapshot.tasks.any(
      (task) =>
          !isAgentTaskHiddenInLineage(task) &&
          const {
            'running',
            'stopping',
            'waiting_confirmation',
          }.contains(task['status']),
    );
    Map<String, dynamic>? editableLatestTask;
    if (widget.onEditLatestTask != null && entries.isNotEmpty) {
      final last = entries.last;
      if (last is AgentRunTurn &&
          canEditLatestAgentTask(
            widget.snapshot,
            last.task,
            hasPendingSubmission: widget.hasPendingSubmission,
          )) {
        editableLatestTask = last.task;
      }
    }
    final editableTaskId = editableLatestTask?['id'] as String?;
    final renderedTaskIds = <String>{
      for (final entry in entries)
        if (entry is AgentRunTurn && entry.task['id'] is String)
          entry.task['id'] as String,
    };
    final memoryUpdatesByTask = <String, List<AgentMemoryUpdateEvent>>{};
    final orphanMemoryUpdates = <AgentMemoryUpdateEvent>[];
    for (final update in agentVisibleMemoryUpdates(widget.snapshot)) {
      if (update.items.isEmpty) continue;
      final tid = update.taskId;
      if (tid != null && renderedTaskIds.contains(tid)) {
        (memoryUpdatesByTask[tid] ??= <AgentMemoryUpdateEvent>[]).add(update);
      } else {
        orphanMemoryUpdates.add(update);
      }
    }
    const orphanMemoryEntryKey = '__memory_updates_orphan__';
    final hasOrphanMemoryUpdates = orphanMemoryUpdates.isNotEmpty;
    final totalItemCount = entries.length + (hasOrphanMemoryUpdates ? 1 : 0);
    final indexById = <String, int>{
      for (var i = 0; i < entries.length; i++) entries[i].id: i,
      if (hasOrphanMemoryUpdates) orphanMemoryEntryKey: entries.length,
    };

    return LayoutBuilder(
      builder: (context, constraints) {
        final contentWidth = constraints.maxWidth.clamp(
          0.0,
          widget.maxContentWidth,
        );
        final horizontalPadding = widget.compact ? 14.0 : 20.0;

        return Stack(
          fit: StackFit.expand,
          children: <Widget>[
            SelectionArea(
              child: NotificationListener<Notification>(
                onNotification: _handleStreamNotification,
                child: ListView.custom(
                  key: const ValueKey('agent-message-stream'),
                  controller: _scrollController,
                  physics: _FollowLatestPhysics(
                    shouldFollow: () => _pinnedToBottom,
                  ),
                  padding: EdgeInsets.fromLTRB(
                    horizontalPadding,
                    16,
                    horizontalPadding,
                    24,
                  ),
                  childrenDelegate: SliverChildBuilderDelegate(
                    (context, index) {
                      if (index == entries.length && hasOrphanMemoryUpdates) {
                        return KeyedSubtree(
                          key: const ValueKey(orphanMemoryEntryKey),
                          child: Center(
                            child: ConstrainedBox(
                              constraints: BoxConstraints(
                                maxWidth: widget.maxContentWidth,
                              ),
                              child: Padding(
                                padding: EdgeInsets.only(
                                  left: widget.compact ? 0 : 40,
                                  bottom: 12,
                                ),
                                child: Align(
                                  alignment: Alignment.centerLeft,
                                  child: AgentMemoryUpdatePill(
                                    events: orphanMemoryUpdates,
                                    onRevokeMemory: widget.onRevokeMemory,
                                    onOpenMemorySettings:
                                        widget.onOpenMemorySettings,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        );
                      }
                      final entry = entries[index];
                      final turnMemoryUpdates = entry is AgentRunTurn
                          ? (memoryUpdatesByTask[entry.task['id'] as String?] ??
                                const <AgentMemoryUpdateEvent>[])
                          : const <AgentMemoryUpdateEvent>[];
                      return KeyedSubtree(
                        key: ValueKey(entry.id),
                        child: Center(
                          child: TweenAnimationBuilder<double>(
                            tween: Tween<double>(end: widget.maxContentWidth),
                            duration: KbMotion.panelOf(context),
                            curve: KbMotion.curve,
                            child: buildAgentThreadEntry(
                              context,
                              entry: entry,
                              contentWidth: contentWidth,
                              compact: widget.compact,
                              forkEnabled: widget.forkEnabled,
                              onFork: widget.onFork,
                              onScheduledTask: widget.onScheduledTask,
                              onOpenWorkRef: widget.onOpenWorkRef,
                              onOpenWorkspaceOutput:
                                  widget.onOpenWorkspaceOutput,
                              conversationTasks: widget.snapshot.tasks,
                              onOpenSentReference: widget.onOpenSentReference,
                              onShowMaterial: widget.onShowMaterial,
                              taskStreamFor: widget.taskStreamFor,
                              describeWorkRef: _refIndex.describe,
                              keyForTask: _keyForTask,
                              runBuilder: widget.runBuilder,
                              onRetryLocalMessage: widget.onRetryLocalMessage,
                              onEditLocalMessage: widget.onEditLocalMessage,
                              onDiscardLocalMessage:
                                  widget.onDiscardLocalMessage,
                              onEditLatestTask:
                                  entry is AgentStreamGoal &&
                                      entry.taskId != null &&
                                      entry.taskId == editableTaskId &&
                                      editableLatestTask != null
                                  ? () => widget.onEditLatestTask!(
                                      editableLatestTask!,
                                    )
                                  : null,
                              isEditingLatestTask:
                                  entry is AgentStreamGoal &&
                                  entry.taskId != null &&
                                  entry.taskId == widget.editingTaskId,
                              onOpenSettings: widget.onOpenSettings,
                              memoryUpdates: turnMemoryUpdates,
                              onRevokeMemory: widget.onRevokeMemory,
                              onOpenMemorySettings: widget.onOpenMemorySettings,
                              isLastEntry: index == entries.length - 1,
                              hasActiveTask: hasActiveTask,
                            ),
                            builder: (context, animatedMaxWidth, child) =>
                                ConstrainedBox(
                                  constraints: BoxConstraints(
                                    maxWidth: animatedMaxWidth,
                                  ),
                                  child: child,
                                ),
                          ),
                        ),
                      );
                    },
                    childCount: totalItemCount,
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
            if (_showJumpToBottom)
              Positioned(
                bottom: 8,
                left: 0,
                right: 0,
                child: Center(
                  child: AgentThreadJumpToLatestPill(
                    onPressed: _scrollToBottomSmooth,
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _FollowLatestPhysics extends ScrollPhysics {
  const _FollowLatestPhysics({required this.shouldFollow, super.parent});

  final bool Function() shouldFollow;

  @override
  _FollowLatestPhysics applyTo(ScrollPhysics? ancestor) => _FollowLatestPhysics(
    shouldFollow: shouldFollow,
    parent: buildParent(ancestor),
  );

  @override
  double adjustPositionForNewDimensions({
    required ScrollMetrics oldPosition,
    required ScrollMetrics newPosition,
    required bool isScrolling,
    required double velocity,
  }) {
    if (shouldFollow() &&
        !isScrolling &&
        newPosition.maxScrollExtent.isFinite) {
      return newPosition.maxScrollExtent;
    }
    return super.adjustPositionForNewDimensions(
      oldPosition: oldPosition,
      newPosition: newPosition,
      isScrolling: isScrolling,
      velocity: velocity,
    );
  }
}
