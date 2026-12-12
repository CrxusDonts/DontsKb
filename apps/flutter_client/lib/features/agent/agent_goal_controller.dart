import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_goal_operation.dart';
import 'agent_protocol.dart';
import 'agent_transcript.dart';

typedef AgentGoalScope = ({String origin, Object? owner, String conversation});

/// Stores in-flight goal and queue operations across [AgentController] restarts
/// for the same authenticated client.
class AgentSessionOperationsStore {
  static final _byClient = Expando<AgentSessionOperationsStore>();

  static AgentSessionOperationsStore forApi(ApiClient api) =>
      _byClient[api] ??= AgentSessionOperationsStore();

  final Map<AgentGoalScope, List<AgentGoalOperation>> goalOperations = {};
  final Map<AgentGoalScope, Map<String, AgentQueueOperation>> queueOperations =
      {};
}

/// Manages queued task transitions (`apply` / `withdraw`) and live goal
/// steering/editing (`steer` / `edit`) with idempotent operation tracking.
class AgentGoalController {
  AgentGoalController({
    required this.api,
    required this.store,
    required this.feedback,
    required this.goalOwner,
    required this.isDisposed,
    required this.currentGeneration,
    required this.currentId,
    required this.hasCurrentConversation,
    required this.selectedScope,
    required this.readSnapshot,
    required this.writeSnapshot,
    required this.readSnapshotFromServer,
    required this.hasPendingTaskSubmission,
    required this.hasUnresolvedSubmission,
    required this.isBusy,
    required this.setBusy,
    required this.bumpExecutionHistoryVersion,
    required this.nextOperationId,
    required this.notifyChanged,
  });

  final ApiClient api;
  final AgentSessionOperationsStore store;
  final AgentFeedback feedback;
  final Object? Function()? goalOwner;
  final bool Function() isDisposed;
  final int Function() currentGeneration;
  final String? Function() currentId;
  final bool Function() hasCurrentConversation;
  final AgentGoalScope? Function() selectedScope;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot next) writeSnapshot;
  final Future<AgentSnapshot> Function(String conversationId)
  readSnapshotFromServer;
  final bool Function() hasPendingTaskSubmission;
  final bool Function() hasUnresolvedSubmission;
  final bool Function() isBusy;
  final void Function(bool value) setBusy;
  final void Function() bumpExecutionHistoryVersion;
  final String Function() nextOperationId;
  final void Function() notifyChanged;

  AgentGoalScope? scopeFor(String conversationId) {
    final owner = goalOwner?.call();
    if (goalOwner != null && owner == null) return null;
    return (origin: api.origin, owner: owner, conversation: conversationId);
  }

  List<AgentGoalOperation> get _currentGoalOperations {
    final conversation = currentId();
    final scope = selectedScope();
    if (conversation == null || scope != scopeFor(conversation)) {
      return const [];
    }
    return store.goalOperations[scope] ?? const [];
  }

  AgentGoalOperation? get pendingSteer => _currentGoalOperations
      .where((operation) => operation.kind == AgentGoalKind.steer)
      .firstOrNull;

  AgentGoalOperation? pendingEdit(String taskId) => _currentGoalOperations
      .where(
        (operation) =>
            operation.kind == AgentGoalKind.edit &&
            operation.target.taskId == taskId,
      )
      .firstOrNull;

  AgentGoalTarget? get steerableGoal {
    final conversation = currentId();
    final scope = selectedScope();
    if (conversation == null ||
        scope == null ||
        scope != scopeFor(conversation)) {
      return null;
    }
    final tasks = readSnapshot()?.tasks ?? const [];
    final active =
        tasks
            .where((task) => ['running', 'stopping'].contains(task['status']))
            .firstOrNull ??
        tasks
            .where((task) => task['status'] == 'waiting_confirmation')
            .firstOrNull;
    if (active == null ||
        active['workflow'] != null ||
        active['status'] == 'stopping') {
      return null;
    }
    return agentGoalTarget(active);
  }

  bool canEditGoal(Map<String, dynamic> task) =>
      task['status'] == 'queued' &&
      task['workflow'] == null &&
      agentGoalTarget(task) != null;

  AgentQueueOperation? pendingQueueAction(String taskId) {
    if (!hasCurrentConversation()) return null;
    return store.queueOperations[selectedScope()]?[taskId];
  }

  AgentGoalTarget? get runningQueueTarget {
    if (!hasCurrentConversation()) return null;
    final running = readSnapshot()?.tasks
        .where(
          (task) => task['status'] == 'running' && task['workflow'] == null,
        )
        .firstOrNull;
    return running == null ? null : agentGoalTarget(running);
  }

  Future<void> changeQueuedTask(
    AgentGoalTarget source,
    AgentQueueAction action, {
    AgentGoalTarget? target,
  }) async {
    final scope = selectedScope();
    final generation = currentGeneration();
    bool current() =>
        !isDisposed() &&
        generation == currentGeneration() &&
        hasCurrentConversation();
    if (isBusy() || hasUnresolvedSubmission() || scope == null || !current()) {
      return;
    }

    final pending = pendingQueueAction(source.taskId);
    if (pending != null && pending.action != action) return;
    if (pending == null) {
      final tasks = readSnapshot()!.tasks;
      final candidates = action == AgentQueueAction.apply
          ? agentWaitingQueue(tasks)
          : tasks.where(agentCanWithdrawQueuedTask);
      final task = candidates
          .where((task) => agentGoalTarget(task) == source)
          .firstOrNull;
      if (task == null ||
          (action == AgentQueueAction.apply &&
              (task['canApplyQueuedText'] != true ||
                  target == null ||
                  target != runningQueueTarget))) {
        feedback.set(AgentFeedbackSource.queue, '任务状态或目标版本已变化，队列操作未提交。');
        notifyChanged();
        return;
      }
    }
    final operation =
        pending ??
        AgentQueueOperation(
          source: source,
          target: target,
          action: action,
          operationId: nextOperationId(),
        );
    final operations = store.queueOperations[scope] ??= {};
    operations[source.taskId] = operation;
    setBusy(true);
    feedback.set(AgentFeedbackSource.queue, null);
    notifyChanged();
    try {
      try {
        final reply = agentMap(
          await api.post(
            '/api/v1/agent/tasks/${Uri.encodeComponent(source.taskId)}/queue-action',
            data: operation.toRequest(),
          ),
        );
        final disposition = action == AgentQueueAction.apply
            ? 'applied'
            : 'removed';
        if (reply['id'] != source.taskId ||
            reply['queueDisposition'] != disposition) {
          throw const FormatException('队列操作缺少确认回执');
        }
        if (current()) {
          final previous = readSnapshot()!;
          writeSnapshot(
            AgentSnapshot(
              previous.conversation,
              [
                for (final task in previous.tasks)
                  if (task['id'] == source.taskId)
                    {...task, ...reply}
                  else
                    task,
              ],
              previous.sequence,
              messages: previous.messages,
              visibleRefs: previous.visibleRefs,
            ),
          );
        }
      } catch (failure) {
        final rejected =
            failure is ApiException &&
            failure.code != 'invalid_response' &&
            const {400, 404, 409, 413, 422}.contains(failure.statusCode);
        if (!rejected) {
          if (current()) {
            feedback.set(AgentFeedbackSource.queue, '队列操作尚未确认，请在该任务上重试。');
          }
          return;
        }
        if (current()) {
          feedback.set(
            AgentFeedbackSource.queue,
            '服务端未受理队列操作，请检查任务是否已开始或目标版本是否变化。',
          );
        }
      }
      operations.remove(source.taskId);
      if (operations.isEmpty) store.queueOperations.remove(scope);
      if (current()) await _refreshGoalTasks(scope.conversation, current);
    } finally {
      setBusy(false);
      notifyChanged();
    }
  }

  Future<void> _refreshGoalTasks(
    String conversation,
    bool Function() current,
  ) async {
    try {
      final fresh = await readSnapshotFromServer(conversation);
      final previous = readSnapshot();
      if (current() &&
          previous != null &&
          fresh.sequence >= previous.sequence) {
        writeSnapshot(fresh.retainingActivityFrom(previous));
        bumpExecutionHistoryVersion();
      }
    } catch (_) {
      // The ordered event stream stays active when the snapshot is unavailable.
    }
  }

  Future<AgentGoalOutcome> changeGoal(
    AgentGoalKind kind,
    AgentGoalTarget target,
    String rawInstruction, {
    bool readOnly = false,
  }) async {
    final conversation = currentId();
    final scope = selectedScope();
    final generation = currentGeneration();
    bool current() =>
        !isDisposed() &&
        generation == currentGeneration() &&
        currentId() == conversation &&
        conversation != null &&
        scopeFor(conversation) == scope;
    final instruction = rawInstruction.trim();
    if (isBusy() ||
        conversation == null ||
        scope == null ||
        !current() ||
        instruction.isEmpty ||
        instruction.length > agentGoalLimit ||
        hasPendingTaskSubmission()) {
      return AgentGoalOutcome.rejected;
    }
    final pending = kind == AgentGoalKind.steer
        ? pendingSteer
        : pendingEdit(target.taskId);
    if (pending != null &&
        (pending.target != target ||
            pending.instruction != instruction ||
            pending.readOnly != readOnly)) {
      return AgentGoalOutcome.unknown;
    }
    if (pending == null) {
      final allowed = kind == AgentGoalKind.steer
          ? steerableGoal == target
          : readSnapshot()!.tasks.any(
              (task) => canEditGoal(task) && agentGoalTarget(task) == target,
            );
      if (!allowed) {
        feedback.set(AgentFeedbackSource.goal, '任务状态或目标版本已变化，输入已保留。');
        notifyChanged();
        return AgentGoalOutcome.rejected;
      }
    }
    final operation =
        pending ??
        AgentGoalOperation(
          readOnly: readOnly,
          kind: kind,
          target: target,
          operationId: nextOperationId(),
          instruction: instruction,
        );
    if (pending == null) {
      (store.goalOperations[scope] ??= []).add(operation);
    }
    setBusy(true);
    feedback.set(AgentFeedbackSource.goal, null);
    notifyChanged();
    try {
      if (!current()) return AgentGoalOutcome.unknown;
      var result = AgentGoalOutcome.acknowledged;
      try {
        final Map<String, dynamic> taskReply;
        if (kind == AgentGoalKind.steer) {
          final accepted = agentMap(
            await api.post(
              '/api/v1/agent/conversations/${Uri.encodeComponent(conversation)}/messages',
              data: operation.toSteerMessageRequest(),
            ),
          );
          taskReply = agentMap(accepted['task']);
        } else {
          taskReply = agentMap(
            await api.patch(
              '/api/v1/agent/tasks/${Uri.encodeComponent(target.taskId)}',
              data: operation.toRequest(),
            ),
          );
        }
        final revision = taskReply['goalRevision'];
        if (taskReply['id'] != target.taskId ||
            revision is! int ||
            revision <= target.revision) {
          throw const FormatException('任务操作缺少确认回执');
        }
      } catch (failure) {
        result =
            failure is ApiException &&
                failure.code != 'invalid_response' &&
                ([400, 404, 409, 413].contains(failure.statusCode) ||
                    [
                      'agent_model_unavailable',
                      'agent_sandbox_unavailable',
                    ].contains(failure.code))
            ? AgentGoalOutcome.rejected
            : AgentGoalOutcome.unknown;
      }
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.unknown) {
        feedback.set(AgentFeedbackSource.goal, '任务操作尚未确认。输入已保留，重试将沿用同一操作标识。');
        return result;
      }
      final remaining = store.goalOperations[scope];
      remaining?.remove(operation);
      if (remaining?.isEmpty == true) store.goalOperations.remove(scope);
      await _refreshGoalTasks(conversation, current);
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.rejected) {
        feedback.set(AgentFeedbackSource.goal, '服务端未受理操作。请检查任务状态和目标版本，输入已保留。');
      }
      return result;
    } finally {
      setBusy(false);
      notifyChanged();
    }
  }
}
