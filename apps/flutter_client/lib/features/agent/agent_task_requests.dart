import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_goal_operation.dart';
import 'agent_protocol.dart';

enum _Action {
  cancel('停止任务'),
  cancelDelegated('停止子任务'),
  resume('继续任务'),
  history('加载历史');

  const _Action(this.label);
  final String label;
}

typedef _TaskRequestKey = ({String task, _Action action, Object? version});

class _TaskAttempt {
  final operationId = const Uuid().v4();
  bool running = false;
  AgentNotice? failure;
}

/// Owns the HTTP requests, in-flight operations and retries shown on each task.
class AgentTaskRequests {
  AgentTaskRequests({
    required this.api,
    required this.readSnapshot,
    required this.updateSnapshot,
    required this.requestScope,
    required this.onChanged,
    this.readSnapshotFromServer,
  });
  final ApiClient api;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot) updateSnapshot;
  final bool Function() Function() requestScope;
  final void Function() onChanged;
  final Future<AgentSnapshot> Function(String conversationId)?
  readSnapshotFromServer;
  final _attempts = <_TaskRequestKey, _TaskAttempt>{};
  bool _compacting = false;
  String? _compactionOperationId;
  String? _compactionInstruction;

  bool get compacting => _compacting;

  Iterable<AgentNotice> failuresFor(String task) => _attempts.entries
      .where((entry) => entry.key.task == task)
      .map((entry) => entry.value.failure)
      .nonNulls;

  Iterable<AgentNotice> get failures =>
      _attempts.values.map((attempt) => attempt.failure).nonNulls;

  Future<void> cancel(String taskId) =>
      _run((task: taskId, action: _Action.cancel, version: null), (_, _) async {
        await api.post(
          '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/cancel',
        );
      });

  bool isCancellingDelegated(String taskId, String childId) =>
      _attempts[(
            task: taskId,
            action: _Action.cancelDelegated,
            version: childId,
          )]
          ?.running ==
      true;

  Future<Map<String, dynamic>> delegatedTaskDetail(
    String taskId,
    String childId, {
    int? afterStep,
    CancelToken? cancelToken,
  }) async {
    final query = afterStep != null && afterStep > 0
        ? <String, dynamic>{'afterStep': afterStep}
        : null;
    return agentMap(
      await api.get(
        '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/delegated/${Uri.encodeComponent(childId)}',
        query: query,
        cancelToken: cancelToken,
      ),
    );
  }

  Future<Map<String, dynamic>?> cancelDelegatedTask(
    String taskId,
    String childId,
  ) async {
    Map<String, dynamic>? updated;
    await _run(
      (task: taskId, action: _Action.cancelDelegated, version: childId),
      (_, isCurrent) async {
        final raw = agentMap(
          await api.post(
            '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/delegated/${Uri.encodeComponent(childId)}/cancel',
          ),
        );
        if (!isCurrent()) return;
        if (raw['id'] is String && (raw['id'] as String).isNotEmpty) {
          updated = raw;
          final current = readSnapshot();
          if (current != null) {
            updateSnapshot(current.withUpdatedDelegatedTask(taskId, raw));
          }
        }
      },
    );
    return updated;
  }

  Future<void> resume(AgentGoalTarget target) async {
    final conversation = readSnapshot()?.conversation['id'];
    if (conversation is! String) return;
    await _run(
      (task: target.taskId, action: _Action.resume, version: target.revision),
      (operation, current) async {
        final accepted = agentMap(
          await api.post(
            '/api/v1/agent/conversations/${Uri.encodeComponent(conversation)}/messages',
            data: {
              'operationId': operation,
              'action': 'resume',
              'targetTaskId': target.taskId,
              'expectedGoalRevision': target.revision,
            },
          ),
        );
        if (current()) {
          updateSnapshot(readSnapshot()!.withAcceptedMessages(accepted));
        }
      },
    );
  }

  Future<void> loadHistory(Map<String, dynamic> task) async {
    final original = readSnapshot();
    final history = agentMap(task['messageHistory']);
    final cursor = history['nextCursor'];
    final taskId = task['id'];
    if (original == null || cursor is! String || taskId is! String) return;
    await _run((task: taskId, action: _Action.history, version: cursor), (
      _,
      isCurrent,
    ) async {
      final page = agentMap(
        await api.get(
          '/api/v1/agent/tasks/${Uri.encodeComponent(taskId)}/messages',
          query: {'cursor': cursor},
        ),
      );
      if (!isCurrent()) return;
      final current = readSnapshot()!;
      final tasks = current.tasks.map((item) {
        if (item['id'] != task['id']) return item;
        final h = agentMap(item['messageHistory']);
        if (h['nextCursor'] != cursor) return item;
        final merged = <String, Map<String, dynamic>>{};
        for (final m in [
          ...agentList(page['items']),
          ...agentList(h['items']),
        ]) {
          if (m['id'] is String) merged[m['id'] as String] = m;
        }
        return {
          ...item,
          'messageHistory': {
            ...h,
            'items': merged.values.toList(),
            'nextCursor': page['nextCursor'],
          },
        };
      }).toList();
      updateSnapshot(
        AgentSnapshot(
          current.conversation,
          tasks,
          current.sequence,
          messages: current.messages,
          visibleRefs: current.visibleRefs,
          contextUsage: current.contextUsage,
        ),
      );
    });
  }

  Future<Map<String, dynamic>?> compactConversation({
    String? instruction,
  }) async {
    final snapshot = readSnapshot();
    final conversationId = snapshot?.conversation['id'];
    if (conversationId is! String || conversationId.isEmpty || _compacting) {
      return null;
    }
    final current = requestScope();
    if (!current()) return null;
    final normalized = instruction?.trim();
    final effectiveInstruction = normalized == null || normalized.isEmpty
        ? null
        : normalized;
    if (_compactionOperationId == null ||
        _compactionInstruction != effectiveInstruction) {
      _compactionOperationId = const Uuid().v4();
      _compactionInstruction = effectiveInstruction;
    }
    final operationId = _compactionOperationId!;
    _compacting = true;
    onChanged();
    try {
      final raw = agentMap(
        await api.post(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/compactions',
          data: <String, Object?>{
            'operationId': operationId,
            'instruction': ?effectiveInstruction,
          },
        ),
      );
      if (!current()) return null;
      _compactionOperationId = null;
      _compactionInstruction = null;
      final latest = readSnapshot();
      if (latest != null && latest.conversation['id'] == conversationId) {
        updateSnapshot(latest.withCompaction(raw));
      }
      // Best-effort snapshot refresh so contextUsage & ring drop immediately.
      try {
        final fresh = readSnapshotFromServer != null
            ? await readSnapshotFromServer!(conversationId)
            : AgentSnapshot.fromJson(
                await api.get(
                  '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/snapshot',
                ),
              );
        if (current() && fresh.conversation['id'] == conversationId) {
          final cur = readSnapshot();
          if (cur != null &&
              cur.conversation['id'] == conversationId &&
              fresh.sequence >= cur.sequence) {
            var merged = fresh.retainingActivityFrom(cur);
            final msgId = raw['messageId'];
            if (msgId is String &&
                msgId.isNotEmpty &&
                !merged.messages.any((m) => m['id'] == msgId)) {
              merged = merged.withCompaction(raw);
            }
            updateSnapshot(merged);
          }
        }
      } on Exception {
        // Compaction already succeeded; ignore transient refresh failure.
      }
      return raw;
    } on ApiException catch (error) {
      if (current() &&
          (error.statusCode ?? 0) >= 400 &&
          (error.statusCode ?? 0) < 500) {
        _compactionOperationId = null;
        _compactionInstruction = null;
      }
      rethrow;
    } finally {
      if (current()) {
        _compacting = false;
        onChanged();
      }
    }
  }

  Future<void> _run(
    _TaskRequestKey key,
    Future<void> Function(String operation, bool Function() isCurrent) send,
  ) async {
    final current = requestScope();
    final attempt = _attempts.putIfAbsent(key, _TaskAttempt.new);
    if (attempt.running || !current()) return;
    attempt.running = true;
    attempt.failure = null;
    onChanged();
    try {
      await send(attempt.operationId, current);
      if (current()) _attempts.remove(key);
    } catch (error) {
      if (current()) {
        attempt.failure = (
          message: '${key.action.label}失败：$error',
          retry: () async {
            if (current() && identical(_attempts[key], attempt)) {
              await _run(key, send);
            }
          },
        );
      }
    } finally {
      if (current()) {
        attempt.running = false;
        onChanged();
      }
    }
  }

  void clear() {
    _attempts.clear();
    _compacting = false;
    _compactionOperationId = null;
    _compactionInstruction = null;
  }
}
