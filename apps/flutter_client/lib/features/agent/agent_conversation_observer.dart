import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';

import '../../data/api_client.dart';
import 'agent_conversation_schedules.dart';
import 'agent_feedback.dart';
import 'agent_goal_controller.dart';
import 'agent_protocol.dart';

/// Observes the active conversation's SSE event stream, handles `409` /
/// [ResyncRequired] snapshot recovery, coalesces high-frequency streaming
/// deltas, pauses on background lifecycle states, and notifies auto-applied
/// receipts.
class AgentConversationObserver with WidgetsBindingObserver {
  AgentConversationObserver({
    required this.api,
    required this.feedback,
    required this.isDisposed,
    required this.currentGeneration,
    required this.scopeFor,
    required this.readSnapshot,
    required this.writeSnapshot,
    required this.readSnapshotFromServer,
    required this.readSchedules,
    required this.confirmObservedSubmission,
    required this.onAutoAppliedBusiness,
    required this.bumpExecutionHistoryVersion,
    required this.loadList,
    required this.notifyChanged,
    this.onConversationTitleChanged,
    this.onStreamDeltasFlushed,
    this.deltaCoalesceDuration = const Duration(milliseconds: 28),
    this.backoffDelays = const <Duration>[
      Duration(seconds: 1),
      Duration(seconds: 2),
      Duration(seconds: 4),
      Duration(seconds: 8),
      Duration(seconds: 15),
    ],
  }) {
    try {
      WidgetsBinding.instance.addObserver(this);
      _observingLifecycle = true;
    } catch (_) {
      // Pure unit tests may construct AgentController without a Flutter binding.
    }
  }

  final ApiClient api;
  final AgentFeedback feedback;
  final bool Function() isDisposed;
  final int Function() currentGeneration;
  final AgentGoalScope? Function(String conversationId) scopeFor;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot next, {required bool workspaceChanged})
  writeSnapshot;
  final Future<AgentSnapshot> Function(String conversationId)
  readSnapshotFromServer;
  final AgentConversationSchedules? Function() readSchedules;
  final VoidCallback confirmObservedSubmission;
  final VoidCallback? onAutoAppliedBusiness;
  final VoidCallback bumpExecutionHistoryVersion;
  final Future<void> Function() loadList;
  final VoidCallback notifyChanged;
  final void Function(String conversationId, String title)?
  onConversationTitleChanged;
  final void Function(Set<String> taskIds)? onStreamDeltasFlushed;
  final Duration deltaCoalesceDuration;
  final List<Duration> backoffDelays;

  CancelToken? _observation;
  Timer? _listRefreshTimer;
  Timer? _deltaTimer;
  Timer? _delayTimer;
  Completer<void>? _delayCompleter;
  Completer<void>? _resumeSignal;
  final _pendingDeltaTaskIds = <String>{};
  final _seenAppliedProposals = <String>{};
  bool _observingLifecycle = false;
  bool _pausedByLifecycle = false;
  bool _needsResyncOnResume = false;
  int _backoffIndex = 0;

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (isDisposed()) return;
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      if (_pausedByLifecycle) return;
      _pausedByLifecycle = true;
      _needsResyncOnResume = true;
      _flushDeltaUpdates();
      _observation?.cancel();
      _cancelDelay();
    } else if (state == AppLifecycleState.resumed) {
      if (!_pausedByLifecycle) return;
      _pausedByLifecycle = false;
      _backoffIndex = 0;
      if (_resumeSignal case final signal? when !signal.isCompleted) {
        signal.complete();
      }
      _resumeSignal = null;
    }
  }

  void seedSeenApplied(AgentSnapshot? snap) {
    _seenAppliedProposals.clear();
    if (snap == null) return;
    for (final task in snap.tasks) {
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        if (proposal['status'] == 'applied' && id is String && id.isNotEmpty) {
          _seenAppliedProposals.add(id);
        }
      }
    }
  }

  void _notifyNewAutoApplied(AgentSnapshot snap) {
    var triggered = false;
    for (final task in snap.tasks) {
      if (isAgentTaskHiddenInLineage(task)) continue;
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        if (proposal['status'] == 'applied' &&
            proposal['autoApproved'] == true &&
            proposal['receipt'] is Map &&
            id is String &&
            id.isNotEmpty &&
            _seenAppliedProposals.add(id)) {
          triggered = true;
        }
      }
    }
    if (triggered) {
      onAutoAppliedBusiness?.call();
    }
  }

  bool _isStructuralDeltaTransition(
    AgentSnapshot previous,
    AgentSnapshot next,
    AgentEvent event,
  ) {
    if (!identical(previous.contextUsage, next.contextUsage)) return true;
    final taskId = event.taskId;
    if (taskId == null) return true;
    final prevTask = previous.tasks.where((t) => t['id'] == taskId).firstOrNull;
    final nextTask = next.tasks.where((t) => t['id'] == taskId).firstOrNull;
    if (prevTask == null || nextTask == null) return true;
    if (event.kind == 'message_delta') {
      final prevText = prevTask['currentText'] as String? ?? '';
      final nextText = nextTask['currentText'] as String? ?? '';
      if (prevText.isEmpty && nextText.isNotEmpty) return true;
      if (prevTask['currentMessageId'] != nextTask['currentMessageId']) {
        return true;
      }
      return false;
    }
    if (event.kind == 'thinking_delta') {
      final prevThinking = prevTask['thinkingSummary'] as String? ?? '';
      final nextThinking = nextTask['thinkingSummary'] as String? ?? '';
      if (prevThinking.trim().isEmpty && nextThinking.trim().isNotEmpty) {
        return true;
      }
      if (prevTask['lastLiveActivityKind'] !=
          nextTask['lastLiveActivityKind']) {
        return true;
      }
      return false;
    }
    return true;
  }

  void _scheduleDeltaFlush(String taskId) {
    _pendingDeltaTaskIds.add(taskId);
    if (_deltaTimer != null) return;
    _deltaTimer = Timer(deltaCoalesceDuration, _flushDeltaUpdates);
  }

  void _flushDeltaUpdates() {
    _deltaTimer?.cancel();
    _deltaTimer = null;
    if (_pendingDeltaTaskIds.isEmpty) return;
    final flushed = Set<String>.of(_pendingDeltaTaskIds);
    _pendingDeltaTaskIds.clear();
    if (isDisposed()) return;
    if (onStreamDeltasFlushed case final handler?) {
      handler(flushed);
    } else {
      notifyChanged();
    }
  }

  void _cancelPendingDeltas() {
    _deltaTimer?.cancel();
    _deltaTimer = null;
    _pendingDeltaTaskIds.clear();
  }

  Future<void> _waitCancellable(Duration duration) {
    final completer = Completer<void>();
    _delayCompleter = completer;
    _delayTimer?.cancel();
    _delayTimer = Timer(duration, () {
      _delayTimer = null;
      if (!completer.isCompleted) completer.complete();
    });
    return completer.future;
  }

  void _cancelDelay() {
    _delayTimer?.cancel();
    _delayTimer = null;
    if (_delayCompleter case final completer? when !completer.isCompleted) {
      completer.complete();
    }
    _delayCompleter = null;
  }

  void _wakeAllWaits() {
    _cancelDelay();
    if (_resumeSignal case final signal? when !signal.isCompleted) {
      signal.complete();
    }
    _resumeSignal = null;
  }

  Duration _nextBackoffDelay() {
    if (backoffDelays.isEmpty) return const Duration(seconds: 1);
    final idx = _backoffIndex.clamp(0, backoffDelays.length - 1);
    if (_backoffIndex < backoffDelays.length - 1) {
      _backoffIndex++;
    }
    return backoffDelays[idx];
  }

  Future<bool> _resyncFromServer(
    String conversationId,
    bool Function() current,
  ) async {
    try {
      final fresh = await readSnapshotFromServer(conversationId);
      if (!current()) return false;
      final previous = readSnapshot();
      final updated = previous == null
          ? fresh
          : fresh.retainingActivityFrom(previous);
      writeSnapshot(updated, workspaceChanged: true);
      _notifyNewAutoApplied(updated);
      confirmObservedSubmission();
      bumpExecutionHistoryVersion();
      feedback.set(AgentFeedbackSource.stream, null);
      notifyChanged();
      return true;
    } catch (e) {
      if (!current()) return false;
      feedback.set(AgentFeedbackSource.stream, '同步失败：$e');
      notifyChanged();
      return false;
    }
  }

  Future<void> observe(String conversationId, int generation) async {
    final scope = scopeFor(conversationId);
    bool current() =>
        !isDisposed() &&
        generation == currentGeneration() &&
        scopeFor(conversationId) == scope;
    var reconnecting = false;
    _backoffIndex = 0;
    while (current()) {
      if (_pausedByLifecycle) {
        final signal = Completer<void>();
        _resumeSignal = signal;
        await signal.future;
        if (!current()) return;
      }
      if (_needsResyncOnResume) {
        _needsResyncOnResume = false;
        await _resyncFromServer(conversationId, current);
        if (!current()) return;
        unawaited(readSchedules()?.reload());
      } else if (reconnecting) {
        unawaited(readSchedules()?.reload());
      }
      reconnecting = true;
      final token = CancelToken();
      _observation = token;
      try {
        final stream = api.stream(
          '/api/v1/agent/conversations/$conversationId/events',
          query: {'after': readSnapshot()!.sequence},
          cancelToken: token,
        );
        await for (final event in parseAgentEvents(
          stream,
          conversationId,
        ).timeout(const Duration(seconds: 30))) {
          if (!current()) return;
          _backoffIndex = 0;
          final previous = readSnapshot()!;
          final next = previous.apply(event);
          final isDelta =
              event.kind == 'message_delta' || event.kind == 'thinking_delta';
          writeSnapshot(next, workspaceChanged: event.affectsWorkspace);
          if (isDelta &&
              event.taskId != null &&
              !_isStructuralDeltaTransition(previous, next, event)) {
            if (feedback.notices.isNotEmpty) {
              feedback.set(AgentFeedbackSource.stream, null);
            }
            _scheduleDeltaFlush(event.taskId!);
            continue;
          }
          _cancelPendingDeltas();
          if (next != previous) {
            if (event.kind == 'title_changed') {
              final nextTitle = next.conversation['title'];
              if (nextTitle is String && nextTitle.trim().isNotEmpty) {
                onConversationTitleChanged?.call(
                  conversationId,
                  nextTitle.trim(),
                );
              }
            }
            _notifyNewAutoApplied(next);
            if (AgentConversationSchedules.shouldReload(event)) {
              unawaited(readSchedules()?.reload());
            }
          }
          confirmObservedSubmission();
          if ([
            'task',
            'result',
            'approval',
            'error',
            'message',
            'delivery',
          ].contains(event.kind)) {
            _listRefreshTimer?.cancel();
            _listRefreshTimer = Timer(const Duration(milliseconds: 500), () {
              if (!isDisposed()) loadList();
            });
          }
          feedback.set(AgentFeedbackSource.stream, null);
          notifyChanged();
        }
        _flushDeltaUpdates();
        if (!current()) return;
        if (_pausedByLifecycle) continue;
        await _waitCancellable(const Duration(milliseconds: 250));
      } catch (e) {
        _flushDeltaUpdates();
        if (!current()) return;
        if (_pausedByLifecycle) {
          _needsResyncOnResume = true;
          continue;
        }
        if (e is ApiException && const {401, 403, 404}.contains(e.statusCode)) {
          final message = switch (e.statusCode) {
            401 => '登录已失效，请重新登录。',
            403 => '无权访问当前会话。',
            _ => '会话不存在或已删除。',
          };
          feedback.set(AgentFeedbackSource.stream, message);
          notifyChanged();
          return;
        }
        if (e is ResyncRequired || (e is ApiException && e.statusCode == 409)) {
          final recovered = await _resyncFromServer(conversationId, current);
          if (!current()) return;
          if (recovered) {
            _backoffIndex = 0;
            await _waitCancellable(const Duration(milliseconds: 250));
            continue;
          }
        } else {
          feedback.set(AgentFeedbackSource.stream, '连接中断，正在重试');
          notifyChanged();
        }
        await _waitCancellable(_nextBackoffDelay());
      }
    }
  }

  void cancelObservation() {
    _cancelPendingDeltas();
    _observation?.cancel();
    _wakeAllWaits();
  }

  void dispose() {
    if (_observingLifecycle) {
      WidgetsBinding.instance.removeObserver(this);
      _observingLifecycle = false;
    }
    _cancelPendingDeltas();
    _observation?.cancel();
    _listRefreshTimer?.cancel();
    _wakeAllWaits();
  }
}
