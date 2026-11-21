package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

public interface TaskCommandStore {
  TaskView enqueue(SessionReference session, String conversation, String operation, String goal);

  TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<MaterialContent> context);

  TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options);

  TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options,
      Long expectedSelectionRevision);

  TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options,
      Long expectedSelectionRevision,
      DocumentWorkflowSource workflow);

  default TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options,
      Long expectedSelectionRevision,
      DocumentWorkflowSource workflow,
      List<String> skillIds) {
    return enqueue(
        session,
        conversation,
        operation,
        goal,
        kind,
        context,
        options,
        expectedSelectionRevision,
        workflow);
  }

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options,
      Long expectedSelectionRevision,
      String workflowDigest);

  default Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options,
      Long expectedSelectionRevision,
      String workflowDigest,
      List<String> skillIds) {
    return admitted(
        owner,
        conversation,
        operation,
        goal,
        kind,
        contextIds,
        options,
        expectedSelectionRevision,
        workflowDigest);
  }

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options,
      Long expectedSelectionRevision);

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds);

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options);

  TaskView steer(
      SessionReference session,
      String taskId,
      String operation,
      long baseRevision,
      String instruction);

  TaskView edit(
      SessionReference session, String taskId, String operation, long baseRevision, String goal);

  TaskView resume(SessionReference session, String taskId, String operation, long baseRevision);

  TaskView cancel(String owner, String taskId);
}
