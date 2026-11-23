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
  });

  final AgentGoalKind kind;
  final AgentGoalTarget target;
  final String operationId, instruction;

  Map<String, Object> toRequest() => {
    'operationId': operationId,
    'baseRevision': target.revision,
    'instruction': instruction,
  };
}
