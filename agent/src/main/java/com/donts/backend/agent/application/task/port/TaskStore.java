package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskKindResolution;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

public interface TaskStore {
  ConversationView createConversation(String owner, String operationId);

  List<ConversationView> conversations(String owner);

  ConversationSnapshot snapshot(String owner, String conversationId);

  default TaskView enqueue(
      SessionReference session,
      String conversationId,
      String operationId,
      String goal,
      ModelView model) {
    return enqueue(session, conversationId, operationId, goal, model, "answer", List.of());
  }

  TaskView enqueue(
      SessionReference session,
      String conversationId,
      String operationId,
      String goal,
      ModelView model,
      String kind,
      List<MaterialContent> context);

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      String kind,
      List<String> contextIds);

  TaskView steer(
      SessionReference session,
      String taskId,
      String operation,
      long baseRevision,
      String instruction);

  TaskView edit(
      SessionReference session, String taskId, String operation, long baseRevision, String goal);

  TaskView resume(SessionReference session, String taskId, String operation, long baseRevision);

  void reserveTool(ExecutionLease lease, String tool);

  void plan(ExecutionLease lease, String text);

  void recordRead(ExecutionLease lease, String material, int offset, int end);

  void retryAnswer(ExecutionLease lease);

  void rubric(ExecutionLease lease, RubricCheck check);

  Optional<MaterialContent> material(ExecutionLease lease, String documentId);

  MaterialContent saveMaterial(ExecutionLease lease, MaterialContent material);

  MaterialContent materialBlob(ExecutionLease lease, String document, String asset);

  MaterialContent readMaterial(String owner, String taskId, String materialId);

  TaskView cancel(String owner, String taskId);

  Optional<ExecutionLease> claim();

  boolean heartbeat(ExecutionLease lease);

  void reserveModel(ExecutionLease lease);

  ExecutionLease resolveKind(ExecutionLease lease, TaskKindResolution resolution);

  void delta(ExecutionLease lease, String text);

  void finish(ExecutionLease lease, String answer, String blocker);

  void recoverExpired();

  List<AgentEventView> events(String owner, String conversationId, long after);

  long firstSequence(String owner, String conversationId);

  <T> T fenced(ExecutionLease lease, Supplier<T> work);
}
