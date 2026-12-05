// Shares Flutter Material primitives with workspace screens.
import 'dart:async';

import 'package:flutter/foundation.dart' show ValueListenable;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_transcript.dart';
import 'agent_schedule_time.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';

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
    this.onOpenWorkRef,
    this.onOpenSentReference,
    this.onShowMaterial,
    this.onScheduledTask,
    this.onFork,
    this.forkEnabled = true,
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
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef,
      onOpenSentReference,
      onShowMaterial;
  final ValueChanged<AgentForkAnchor>? onFork;
  final bool forkEnabled;
  final ValueChanged<String>? onScheduledTask;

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
  _WorkRefIndex? _workRefIndex;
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
      // Check currently mounted task indices to step in the right direction.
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
    // Layout corrections and the tail of a bounce belong to the old scroll.
    // Allow following again when the reader starts another scroll to the end.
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
    // Scroll corrections can arrive during layout. Read the final metrics after the frame.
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

  @override
  Widget build(BuildContext context) {
    final entries = agentTranscript(widget.snapshot);
    _lastEntries = entries;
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
        final contentWidth = constraints.maxWidth.clamp(0.0, 768.0);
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
                      final entry = entries[index];
                      return KeyedSubtree(
                        key: ValueKey(entry.id),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 768),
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
            if (_showJumpToBottom)
              Positioned(
                bottom: 8,
                left: 0,
                right: 0,
                child: Center(
                  child: _JumpToLatestPill(onPressed: _scrollToBottomSmooth),
                ),
              ),
          ],
        );
      },
    );
  }

  _WorkRefIndex get _refIndex {
    final snap = widget.snapshot;
    if (!identical(_indexedSnapshot, snap) || _workRefIndex == null) {
      _indexedSnapshot = snap;
      _workRefIndex = _WorkRefIndex.fromSnapshot(snap);
    }
    return _workRefIndex!;
  }

  ({String title, String? versionLabel}) _describeWorkRef(
    Map<String, dynamic> ref,
  ) => _refIndex.describe(ref);

  Widget? _messageMenu(BuildContext context, AgentForkAnchor? anchor) {
    final kb = context.kb;

    final onFork = widget.onFork;
    return anchor == null || onFork == null
        ? null
        : PopupMenuButton<AgentForkAnchor>(
            tooltip: '消息操作',
            constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
            padding: EdgeInsets.zero,
            enabled: widget.forkEnabled,
            icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
            onSelected: onFork,
            itemBuilder: (menuContext) => [
              kbPopupMenuItem<AgentForkAnchor>(
                menuContext,
                value: anchor,
                icon: LucideIcons.gitFork,
                label: '从这里另开对话',
              ),
            ],
          );
  }

  Widget _buildEntry(
    BuildContext context,
    AgentStreamEntry entry,
    double contentWidth, {
    bool inlineMenu = true,
    bool isLastEntry = false,
    bool hasActiveTask = false,
    List<Map<String, dynamic>> usedSources = const [],
    String? streamTaskId,
  }) {
    final kb = context.kb;
    final menu = inlineMenu ? _messageMenu(context, entry.forkAnchor) : null;
    return switch (entry) {
      AgentScheduleEvent(
        :final taskId,
        :final instruction,
        :final scheduledFor,
      ) =>
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const Icon(LucideIcons.calendarClock, size: 18),
          title: const Text('定时任务已触发'),
          subtitle: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(instruction),
              if (scheduledFor != null)
                Text(
                  localScheduleInstant(scheduledFor),
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                ),
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (taskId != null && widget.onScheduledTask != null)
                    TextButton(
                      onPressed: () => widget.onScheduledTask!(taskId),
                      child: const Text('查看本次运行'),
                    ),
                  IconButton(
                    tooltip: '复制定时任务指令',
                    icon: const Icon(LucideIcons.copy, size: 14),
                    onPressed: () async {
                      try {
                        await Clipboard.setData(
                          ClipboardData(text: instruction),
                        );
                      } on PlatformException {
                        if (context.mounted) {
                          showKbToast(
                            context,
                            '无法复制指令。',
                            tone: KbStatusTone.warning,
                          );
                        }
                      }
                    },
                  ),
                  ?menu,
                ],
              ),
            ],
          ),
        ),
      AgentStreamGoal(
        :final text,
        :final taskId,
        :final sourceRef,
        :final sentReferences,
        :final isActiveTask,
        :final authoredByUser,
        :final pending,
        :final failed,
        :final waiting,
      ) =>
        Padding(
          padding: const EdgeInsets.only(top: 12, bottom: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Align(
                alignment: authoredByUser
                    ? Alignment.centerRight
                    : Alignment.centerLeft,
                child: Column(
                  crossAxisAlignment: authoredByUser
                      ? CrossAxisAlignment.end
                      : CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    if (failed)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text(
                          '发送失败',
                          style: kb.uiTextStyle(fontSize: 11, color: kb.danger),
                        ),
                      ),
                    if (sourceRef != null &&
                        agentMap(sourceRef['ref']).isNotEmpty) ...<Widget>[
                      ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: (contentWidth * 0.80).clamp(180.0, 608.0),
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
                    if (!authoredByUser)
                      Text(
                        '任务目标',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    _GoalBubble(
                      authoredByUser: authoredByUser,
                      menu: menu,
                      text: text,
                      compact: widget.compact,
                      maxBubbleWidth: (contentWidth * 0.80).clamp(180.0, 608.0),
                      allowCopy: !pending && text.trim().isNotEmpty,
                    ),
                    if (sentReferences.isNotEmpty)
                      Wrap(
                        alignment: WrapAlignment.end,
                        spacing: 4,
                        runSpacing: 4,
                        children: [
                          for (final entry in sentReferences)
                            _MessageWorkRefPill(
                              ref: agentMap(entry['ref']),
                              title: '${entry['title'] ?? '引用对象'}',
                              prefix: entry['purpose'] == 'edit_target'
                                  ? '要修改的${agentMap(entry['ref'])['refType'] == 'document' ? '文章' : '内容'}'
                                  : '我附带的${agentMap(entry['ref'])['refType'] == 'document' ? '文章' : '上下文'}',
                              versionLabel: entry['versionLabel'] as String?,
                              onTap: widget.onOpenSentReference == null
                                  ? null
                                  : () => widget.onOpenSentReference!(
                                      agentMap(entry['ref']),
                                    ),
                            ),
                        ],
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
                    child: Padding(
                      padding: EdgeInsets.symmetric(vertical: 6),
                      child: KbSpinner(label: 'Agent 正在响应'),
                    ),
                  ),
                ),
            ],
          ),
        ),
      AgentStreamAssistant(
        :final text,
        :final isStreaming,
        :final isProcessNote,
        :final references,
      ) =>
        Padding(
          padding: EdgeInsets.only(
            top: isProcessNote ? 2 : 6,
            bottom: isProcessNote ? 6 : 6,
          ),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (isProcessNote)
                  Container(
                    padding: const EdgeInsets.only(left: 11),
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: AgentMarkdownView(
                      data: text,
                      isStreaming: false,
                      compact: true,
                      muted: true,
                      usedSources: usedSources,
                      onShowMaterial: widget.onShowMaterial,
                    ),
                  )
                else ...[
                  if (isStreaming &&
                      streamTaskId != null &&
                      widget.taskStreamFor != null)
                    ValueListenableBuilder<AgentTaskStreamState>(
                      valueListenable: widget.taskStreamFor!(streamTaskId),
                      builder: (context, live, _) => AgentMarkdownView(
                        data: live.currentText.isNotEmpty
                            ? live.currentText
                            : text,
                        isStreaming: true,
                        compact: widget.compact,
                        usedSources: usedSources,
                        onShowMaterial: widget.onShowMaterial,
                      ),
                    )
                  else
                    AgentMarkdownView(
                      data: text,
                      isStreaming: isStreaming,
                      compact: widget.compact,
                      usedSources: usedSources,
                      onShowMaterial: widget.onShowMaterial,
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
                              return _MessageWorkRefPill(
                                ref: ref,
                                title: info.title,
                                versionLabel: info.versionLabel,
                                onTap: widget.onOpenWorkRef == null
                                    ? null
                                    : () => widget.onOpenWorkRef!(ref),
                              );
                            },
                          ),
                      ],
                    ),
                  ],
                ],
                ?menu,
              ],
            ),
          ),
        ),
      AgentRunTurn(:final task, :final interim, :final answer) => Padding(
        key: _keyForTask(task['id'] as String),
        padding: const EdgeInsets.only(bottom: 16),
        child: widget.runBuilder(
          context,
          task,
          interim.isEmpty && answer == null
              ? null
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final note in interim)
                      KeyedSubtree(
                        key: ValueKey(note.id),
                        child: _buildEntry(
                          context,
                          note,
                          contentWidth,
                          usedSources: agentList(task['usedSources']),
                        ),
                      ),
                    if (answer != null)
                      KeyedSubtree(
                        key: ValueKey(answer.id),
                        child: _buildEntry(
                          context,
                          answer,
                          contentWidth,
                          inlineMenu: false,
                          usedSources: agentList(task['usedSources']),
                          streamTaskId: task['id'] as String?,
                        ),
                      ),
                  ],
                ),
          _messageMenu(context, answer?.forkAnchor),
        ),
      ),
      AgentCompactionSummary(
        :final id,
        :final summary,
        :final compactedTurns,
        :final sourceChars,
        :final summaryChars,
        :final instruction,
      ) =>
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: _CompactionSummaryDivider(
            entryId: id,
            summary: summary,
            compactedTurns: compactedTurns,
            sourceChars: sourceChars,
            summaryChars: summaryChars,
            instruction: instruction,
          ),
        ),
    };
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
    // Apply growth of the live answer in viewport layout, before any frame
    // gets painted at an outdated scroll offset.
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

class _GoalBubble extends StatefulWidget {
  const _GoalBubble({
    required this.menu,
    required this.text,
    required this.compact,
    required this.maxBubbleWidth,
    required this.allowCopy,
    required this.authoredByUser,
  });

  final Widget? menu;
  final String text;
  final bool compact;
  final double maxBubbleWidth;
  final bool allowCopy, authoredByUser;

  @override
  State<_GoalBubble> createState() => _GoalBubbleState();
}

class _GoalBubbleState extends State<_GoalBubble> {
  bool _hovered = false;
  bool _focused = false;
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
    final touch = switch (Theme.of(context).platform) {
      TargetPlatform.android || TargetPlatform.iOS => true,
      _ => false,
    };
    final showCopy =
        widget.allowCopy &&
        (_hovered ||
            _copied ||
            _focused ||
            touch ||
            MediaQuery.accessibleNavigationOf(context));
    final bubble = ConstrainedBox(
      constraints: BoxConstraints(maxWidth: widget.maxBubbleWidth),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
        decoration: BoxDecoration(
          color: widget.authoredByUser ? kb.well : kb.glassSolid,
          borderRadius: kb.borderRadiusTile,
          border: widget.authoredByUser
              ? null
              : Border.all(color: kb.rimFlat, width: 0.5),
        ),
        child: Text(
          widget.text,
          style: kb.uiTextStyle(
            fontSize: widget.compact ? 13.5 : 14.5,
            height: 1.62,
            color: kb.ink,
          ),
        ),
      ),
    );

    if (!widget.allowCopy) return bubble;

    return Focus(
      canRequestFocus: false,
      onFocusChange: (value) => setState(() => _focused = value),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            ?widget.menu,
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
                      padding: EdgeInsets.all(touch ? 12 : 6),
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
    this.prefix,
    this.versionLabel,
    this.onTap,
  });

  final Map<String, dynamic> ref;
  final String title;
  final String? prefix;
  final String? versionLabel;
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
    final label = '${widget.prefix ?? ''}《${widget.title}》$version';
    final interactive = widget.onTap != null;
    final bg = _hovered ? kb.well : kb.glassSolid;
    final fg = kb.ink;
    final chipRadius = kb.borderRadiusTile;

    final chip = Container(
      constraints: const BoxConstraints(maxWidth: 280),
      padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: chipRadius,
        border: Border.all(color: kb.rimFlat, width: 0.5),
        boxShadow: kb.shadowGlass,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 13, color: kb.ink2),
          const SizedBox(width: 7),
          Flexible(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.prefix != null || version.isNotEmpty)
                  Text(
                    [
                      ?widget.prefix,
                      if (version.isNotEmpty) version,
                    ].join(' · '),
                    style: kb.tabularTextStyle(fontSize: 11, color: kb.ink2),
                  ),
                Text(
                  widget.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );

    if (!interactive) return chip;
    return Semantics(
      container: true,
      button: true,
      label: label,
      onTap: widget.onTap,
      excludeSemantics: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: Colors.transparent,
          borderRadius: chipRadius,
          child: InkWell(
            borderRadius: chipRadius,
            onTap: widget.onTap,
            child: chip,
          ),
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
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
            decoration: BoxDecoration(
              color: _hovered ? kb.glassSolid : kb.glassChrome,
              borderRadius: kb.borderRadiusFull,
              border: Border.all(color: kb.rimFlat, width: 0.5),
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

class _WorkRefIndex {
  _WorkRefIndex({
    required this.visibleRefs,
    required this.outputs,
    required this.materials,
    required this.proposals,
    required this.taskGoals,
  });

  factory _WorkRefIndex.fromSnapshot(AgentSnapshot snapshot) {
    final visibleRefs = <String, ({String title, String? versionLabel})>{};
    for (final summary in snapshot.visibleRefs) {
      final key = agentWorkRefKey(agentMap(summary['ref']));
      if (key == null) continue;
      final title = '${summary['title'] ?? ''}'.trim();
      if (title.isNotEmpty) {
        visibleRefs.putIfAbsent(
          key,
          () =>
              (title: title, versionLabel: summary['versionLabel'] as String?),
        );
      }
    }

    final outputs = <(Object?, Object?, Object?), String>{};
    final materials = <Object?, ({String title, String? versionLabel})>{};
    final proposals = <Object?, String>{};
    final taskGoals = <Object?, String>{};

    for (final task in snapshot.tasks) {
      final taskId = task['id'];
      if (taskId != null) {
        final goal = '${task['goal'] ?? ''}'.trim();
        if (goal.isNotEmpty) taskGoals.putIfAbsent(taskId, () => goal);
      }
      for (final output in agentList(task['workspaceOutputs'])) {
        final name = '${output['fileName'] ?? ''}'.trim();
        if (name.isNotEmpty) {
          outputs.putIfAbsent((
            taskId,
            output['id'],
            output['version'] ?? 1,
          ), () => name);
        }
      }
      for (final material in agentList(task['materials'])) {
        final id = material['id'];
        final title = '${material['title'] ?? ''}'.trim();
        if (id != null && title.isNotEmpty) {
          final rev = material['revision'] is int
              ? 'r${material['revision']}'
              : null;
          materials.putIfAbsent(id, () => (title: title, versionLabel: rev));
        }
      }
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        final summary = '${proposal['summary'] ?? ''}'.trim();
        if (id != null && summary.isNotEmpty) {
          proposals.putIfAbsent(id, () => summary);
        }
      }
    }

    return _WorkRefIndex(
      visibleRefs: visibleRefs,
      outputs: outputs,
      materials: materials,
      proposals: proposals,
      taskGoals: taskGoals,
    );
  }

  final Map<String, ({String title, String? versionLabel})> visibleRefs;
  final Map<(Object?, Object?, Object?), String> outputs;
  final Map<Object?, ({String title, String? versionLabel})> materials;
  final Map<Object?, String> proposals;
  final Map<Object?, String> taskGoals;

  ({String title, String? versionLabel}) describe(Map<String, dynamic> ref) {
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
      if (visibleRefs[key] case final summary?) {
        return (
          title: summary.title,
          versionLabel: summary.versionLabel ?? version,
        );
      }
    }
    if (type == 'output') {
      final name =
          outputs[(ref['sourceTaskId'], ref['outputId'], ref['version'])];
      if (name != null) return (title: name, versionLabel: version);
      final path = ref['relativePath'];
      if (path is String && path.isNotEmpty) {
        return (title: path.split('/').last, versionLabel: version);
      }
      return (title: '产物文件', versionLabel: version);
    }
    if (type == 'material') {
      if (materials[ref['materialId']] case final material?) {
        return material;
      }
      return (title: '参考材料', versionLabel: null);
    }
    if (type == 'proposal') {
      if (proposals[ref['proposalId']] case final summary?) {
        return (title: summary, versionLabel: null);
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
      if (taskGoals[ref['taskId']] case final goal?) {
        final preview = goal.length > 24 ? '${goal.substring(0, 24)}…' : goal;
        return (title: preview, versionLabel: 'r${ref['goalRevision'] ?? 1}');
      }
      return (title: '关联任务', versionLabel: null);
    }
    return (title: '引用对象', versionLabel: null);
  }
}

class _CompactionSummaryDivider extends StatefulWidget {
  const _CompactionSummaryDivider({
    required this.entryId,
    required this.summary,
    this.compactedTurns,
    this.sourceChars,
    this.summaryChars,
    this.instruction,
  });

  final String entryId;
  final String summary;
  final int? compactedTurns;
  final int? sourceChars;
  final int? summaryChars;
  final String? instruction;

  @override
  State<_CompactionSummaryDivider> createState() =>
      _CompactionSummaryDividerState();
}

class _CompactionSummaryDividerState extends State<_CompactionSummaryDivider> {
  bool _expanded = false;
  bool _hovered = false;

  void _toggle() {
    const AgentTimelineRead().dispatch(context);
    setState(() => _expanded = !_expanded);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final turns = widget.compactedTurns;
    final heading = turns != null && turns > 0
        ? '已压缩较早上下文（涵盖 $turns 轮）'
        : '已压缩较早上下文';
    final action = _expanded ? '收起摘要' : '查看摘要';
    final label = '$heading · $action';
    final trimmedSummary = widget.summary.trim();
    final sourceChars = widget.sourceChars;
    final summaryChars = widget.summaryChars;

    final pill = Semantics(
      button: true,
      expanded: _expanded,
      label: label,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: _hovered || _expanded ? kb.well : kb.glassSolid,
          shape: StadiumBorder(side: BorderSide(color: kb.rimFlat, width: 0.5)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            key: ValueKey('agent-compaction-summary-toggle-${widget.entryId}'),
            onTap: _toggle,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(LucideIcons.minimize2, size: 12, color: kb.fgMuted),
                  const SizedBox(width: 6),
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  AnimatedRotation(
                    turns: _expanded ? 0.5 : 0,
                    duration: KbMotion.fastOf(context),
                    child: Icon(
                      LucideIcons.chevronDown,
                      size: 13,
                      color: kb.fgFaint,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        LayoutBuilder(
          builder: (context, constraints) {
            final maxPillWidth = (constraints.maxWidth - 48).clamp(
              120.0,
              constraints.maxWidth,
            );
            return Row(
              children: <Widget>[
                Expanded(child: Container(height: 0.5, color: kb.hairline)),
                const SizedBox(width: 10),
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: maxPillWidth),
                  child: pill,
                ),
                const SizedBox(width: 10),
                Expanded(child: Container(height: 0.5, color: kb.hairline)),
              ],
            );
          },
        ),
        if (_expanded) ...<Widget>[
          const SizedBox(height: 10),
          Container(
            key: ValueKey('agent-compaction-summary-body-${widget.entryId}'),
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kb.readingSurfaceSolid,
              borderRadius: kb.borderRadiusTile,
              border: Border.all(color: kb.rimFlat, width: 0.5),
              boxShadow: kb.shadowGlass,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.instruction case final focus?)
                  Container(
                    width: double.infinity,
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: kb.borderRadiusRibbon,
                    ),
                    child: Text(
                      '保留重点：$focus',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                if (trimmedSummary.isNotEmpty)
                  AgentMarkdownView(data: trimmedSummary, compact: true)
                else
                  Text(
                    '暂无交接摘要内容。',
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
                  ),
                if (sourceChars != null &&
                    sourceChars > 0 &&
                    summaryChars != null &&
                    summaryChars > 0) ...<Widget>[
                  const SizedBox(height: 10),
                  Text(
                    '原文 $sourceChars 字 → 摘要 $summaryChars 字',
                    style: kb.uiTextStyle(fontSize: 11, color: kb.fgFaint),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}
