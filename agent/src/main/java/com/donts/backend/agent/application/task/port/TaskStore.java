package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

public interface TaskStore {
  default void toolExecution(ExecutionLease lease, ExecutionItemDetail detail) {}

  default ExecutionItemPage executionItems(String owner, String task, String cursor) {
    throw new UnsupportedOperationException("Execution history unavailable");
  }

  default ExecutionItemDetail executionItem(String owner, String task, String item) {
    throw new UnsupportedOperationException("Execution history unavailable");
  }

  default void sandboxEvent(ExecutionLease lease, SandboxEventView event) {}

  default TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options) {
    if (!options.equals(ExecutionInputs.empty())) {
      throw new UnsupportedOperationException("Sandbox admission is unavailable");
    }
    return enqueue(session, conversation, operation, goal, model, kind, context);
  }

  default Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options) {
    if (!options.equals(ExecutionInputs.empty())) {
      throw new UnsupportedOperationException("Sandbox admission is unavailable");
    }
    return admitted(owner, conversation, operation, goal, kind, contextIds);
  }

  ConversationView createConversation(String owner, String operationId);

  List<ConversationView> conversations(String owner);

  ConversationSnapshot snapshot(String owner, String conversationId);

  default TaskView enqueue(
      SessionReference session,
      String conversationId,
      String operationId,
      String goal,
      ModelView model) {
    return enqueue(session, conversationId, operationId, goal, model, TaskKind.AGENT, List.of());
  }

  TaskView enqueue(
      SessionReference session,
      String conversationId,
      String operationId,
      String goal,
      ModelView model,
      TaskKind kind,
      List<MaterialContent> context);

  Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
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

  /**
   * 当前围栏下的冻结材料元数据，不读取其他任务或材料正文。
   */
  List<MaterialView> materialViews(ExecutionLease lease);

  Optional<MaterialContent> material(ExecutionLease lease, String documentId);

  MaterialContent saveMaterial(ExecutionLease lease, MaterialContent material);

  MaterialContent materialBlob(ExecutionLease lease, String document, String asset);

  MaterialContent readMaterial(String owner, String taskId, String materialId);

  TaskView cancel(String owner, String taskId);

  Optional<ExecutionLease> claim();

  boolean heartbeat(ExecutionLease lease);

  void reserveModel(ExecutionLease lease);

  void delta(ExecutionLease lease, String text);

  void thinking(ExecutionLease lease, String text);

  /** 原生模型/工具生成阶段的展示进度；不预留工具额度，不代表已经执行。 */
  void progress(ExecutionLease lease, String action);

  void finish(ExecutionLease lease, String answer, String blocker);

  void recoverExpired();

  List<AgentEventView> events(String owner, String conversationId, long after);

  long firstSequence(String owner, String conversationId);

  <T> T fenced(ExecutionLease lease, Supplier<T> work);
}
