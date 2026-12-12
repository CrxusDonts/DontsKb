enum AgentGoalKind { edit, steer }

enum AgentGoalOutcome { acknowledged, rejected, unknown }

typedef AgentGoalTarget = ({String taskId, int revision});

const agentGoalLimit = 18000;

AgentGoalTarget? agentGoalTarget(Map<String, dynamic> task) {
  final id = task['id'], revision = task['goalRevision'];
  return id is String && id.isNotEmpty && revision is int && revision > 0
      ? (taskId: id, revision: revision)
      : null;
}

class AgentGoalOperation {
  const AgentGoalOperation({
    required this.kind,
    required this.target,
    required this.operationId,
    required this.instruction,
    this.readOnly = false,
  });

  final bool readOnly;
  final AgentGoalKind kind;
  final AgentGoalTarget target;
  final String operationId, instruction;

  /// Request body for `PATCH /api/v1/agent/tasks/{id}` (queued goal edit).
  Map<String, Object> toRequest() => {
    'operationId': operationId,
    'baseRevision': target.revision,
    'instruction': instruction,
  };

  /// Request body for `POST /api/v1/agent/conversations/{id}/messages` (`action: steer`).
  Map<String, Object> toSteerMessageRequest() => {
    'operationId': operationId,
    'action': 'steer',
    if (readOnly) 'executionInputs': {'readOnly': true},
    'content': instruction,
    'targetTaskId': target.taskId,
    'expectedGoalRevision': target.revision,
  };
}

enum AgentQueueAction { apply, withdraw }

bool agentCanWithdrawQueuedTask(Map<String, dynamic> task) =>
    task['status'] == 'queued' &&
    task['canManageQueuedTask'] == true &&
    task['queueDisposition'] == null;

class AgentQueueOperation {
  const AgentQueueOperation({
    required this.source,
    required this.target,
    required this.action,
    required this.operationId,
  });

  final AgentGoalTarget source;
  final AgentGoalTarget? target;
  final AgentQueueAction action;
  final String operationId;

  Map<String, Object> toRequest() => {
    'operationId': operationId,
    'goalRevision': source.revision,
    'action': action.name,
    if (target case final selected?) ...{
      'targetTaskId': selected.taskId,
      'targetGoalRevision': selected.revision,
    },
  };
}
