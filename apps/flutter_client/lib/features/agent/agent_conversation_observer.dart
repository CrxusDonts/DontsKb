import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_conversation_schedules.dart';
import 'agent_feedback.dart';
import 'agent_goal_controller.dart';
import 'agent_protocol.dart';

/// Observes the active conversation's SSE event stream, handles `409` /
/// [ResyncRequired] snapshot recovery, and notifies auto-applied receipts.
class AgentConversationObserver {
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
  });

  final ApiClient api;
  final AgentFeedback feedback;
  final bool Function() isDisposed;
  final int Function() currentGeneration;
  final AgentGoalScope? Function(String conversationId) scopeFor;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot next) writeSnapshot;
  final Future<AgentSnapshot> Function(String conversationId)
  readSnapshotFromServer;
  final AgentConversationSchedules? Function() readSchedules;
  final VoidCallback confirmObservedSubmission;
  final VoidCallback? onAutoAppliedBusiness;
  final VoidCallback bumpExecutionHistoryVersion;
  final Future<void> Function() loadList;
  final VoidCallback notifyChanged;

  CancelToken? _observation;
  Timer? _listRefreshTimer;
  final _seenAppliedProposals = <String>{};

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

  Future<void> observe(String conversationId, int generation) async {
    final scope = scopeFor(conversationId);
    bool current() =>
        !isDisposed() &&
        generation == currentGeneration() &&
        scopeFor(conversationId) == scope;
    var reconnecting = false;
    while (current()) {
      if (reconnecting) unawaited(readSchedules()?.reload());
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
          final previous = readSnapshot()!;
          final next = previous.apply(event);
          writeSnapshot(next);
          if (next != previous) {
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
        if (!current()) return;
        await Future<void>.delayed(const Duration(milliseconds: 250));
      } catch (e) {
        if (!current()) return;
        if (e is ResyncRequired || (e is ApiException && e.statusCode == 409)) {
          try {
            final fresh = await readSnapshotFromServer(conversationId);
            if (!current()) return;
            final updated = fresh.retainingActivityFrom(readSnapshot()!);
            writeSnapshot(updated);
            _notifyNewAutoApplied(updated);
            confirmObservedSubmission();
            bumpExecutionHistoryVersion();
            feedback.set(AgentFeedbackSource.stream, null);
            notifyChanged();
          } catch (e) {
            if (!current()) return;
            feedback.set(AgentFeedbackSource.stream, '同步失败：$e');
            notifyChanged();
          }
        } else {
          feedback.set(AgentFeedbackSource.stream, '连接中断，正在重试');
          notifyChanged();
        }
        await Future<void>.delayed(const Duration(seconds: 2));
      }
    }
  }

  void cancelObservation() {
    _observation?.cancel();
  }

  void dispose() {
    _observation?.cancel();
    _listRefreshTimer?.cancel();
  }
}
