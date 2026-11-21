package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.DocumentCandidate;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowAdmission;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskManagementStore;
import com.donts.backend.agent.domain.task.model.TaskSubmission;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.Query;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class AgentService {
  /**
   * 可信执行身份与原始会话有效性的访问入口。
   */
  private final ExecutionIdentity identity;

  /**
   * 任务接纳、状态及会话读写端口。
   */
  private final TaskManagementStore store;

  /**
   * 材料冻结、持久化与读取用例。
   */
  private final KnowledgeMaterials materials;

  /**
   * 知识模块公开的搜索入口，不访问知识仓储内部实现。
   */
  private final KnowledgeSearchApi search;

  /**
   * 沙箱受理前的显式授权与输入检查。
   */
  private final SandboxAdmissions sandboxes;

  private static String operation(String id) {
    try {
      return UUID.fromString(id).toString();
    } catch (RuntimeException _) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public ConversationView create(String operationId) {
    return create(operationId, null);
  }

  public ConversationView create(
      String operationId,
      com.donts.backend.agent.application.model.dto.ModelSelection initialSelection) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    return store.createConversation(session, clientOperationId, initialSelection);
  }

  public List<ConversationView> conversations() {
    String ownerId = identity.capture().ownerId();
    return store.conversations(ownerId);
  }

  public ConversationSnapshot snapshot(String id) {
    String ownerId = identity.capture().ownerId();
    return store.snapshot(ownerId, id);
  }

  public TaskView submit(
      String id, String operationId, String goal, String kind, List<String> contextDocumentIds) {
    return submit(id, operationId, goal, kind, contextDocumentIds, List.of());
  }

  public TaskView submit(
      String id,
      String operationId,
      String goal,
      String kind,
      List<String> contextDocumentIds,
      List<String> contextCaptureIds) {
    return submit(
        id,
        operationId,
        goal,
        kind,
        contextDocumentIds,
        contextCaptureIds,
        ExecutionInputs.empty());
  }

  public TaskView submit(
      String id,
      String operationId,
      String goal,
      String kind,
      List<String> contextDocumentIds,
      List<String> contextCaptureIds,
      ExecutionInputs executionInputs) {
    return submit(
        id, operationId, goal, kind, contextDocumentIds, contextCaptureIds, executionInputs, null);
  }

  public TaskView submit(
      String id,
      String operationId,
      String goal,
      String kind,
      List<String> contextDocumentIds,
      List<String> contextCaptureIds,
      ExecutionInputs executionInputs,
      Long expectedSelectionRevision) {
    return submit(
        id,
        operationId,
        goal,
        kind,
        contextDocumentIds,
        contextCaptureIds,
        executionInputs,
        expectedSelectionRevision,
        null);
  }

  public TaskView submit(
      String id,
      String operationId,
      String goal,
      String kind,
      List<String> contextDocumentIds,
      List<String> contextCaptureIds,
      ExecutionInputs executionInputs,
      Long expectedSelectionRevision,
      DocumentWorkflowInput workflow) {
    return submit(
        id,
        operationId,
        goal,
        kind,
        contextDocumentIds,
        contextCaptureIds,
        executionInputs,
        expectedSelectionRevision,
        workflow,
        List.of());
  }

  public TaskView submit(
      String id,
      String operationId,
      String goal,
      String kind,
      List<String> contextDocumentIds,
      List<String> contextCaptureIds,
      ExecutionInputs executionInputs,
      Long expectedSelectionRevision,
      DocumentWorkflowInput workflow,
      List<String> skillIds) {
    ExecutionInputs options = executionInputs == null ? ExecutionInputs.empty() : executionInputs;
    List<String> normalizedSkillIds = AgentSkills.normalizeTaskSkillIds(skillIds);
    // 1. 捕获可信身份并规范化完整输入，后续归属和幂等判断只使用此快照。
    SessionReference session = identity.capture();
    TaskSubmission submission =
        TaskSubmission.normalize(operationId, goal, kind, contextDocumentIds, contextCaptureIds);
    if (workflow != null) {
      if (!submission.contextIds().isEmpty()
          || !options.equals(ExecutionInputs.empty())
          || !normalizedSkillIds.isEmpty()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return submitWorkflow(
          session, id, submission, expectedSelectionRevision, workflow.normalized());
    }

    // 2. 优先回放已接纳的相同操作；重试不依赖当前模型可用性，也不重复读取外部材料。
    Optional<TaskView> existing =
        store.admitted(
            session.ownerId(),
            id,
            submission.operationId(),
            submission.goal(),
            submission.kind(),
            submission.contextIds(),
            options,
            expectedSelectionRevision,
            null,
            normalizedSkillIds);
    if (existing.isPresent()) {
      return existing.get();
    }

    sandboxes.validate(session.ownerId(), options);
    // 3. 新任务才检查模型并冻结当前材料快照，最后由存储端口原子接纳任务。
    List<MaterialContent> context =
        submission.contextIds().stream()
            .map(doc -> materials.freeze(session.ownerId(), doc))
            .toList();
    return store.enqueue(
        session,
        id,
        submission.operationId(),
        submission.goal(),
        submission.kind(),
        context,
        options,
        expectedSelectionRevision,
        null,
        normalizedSkillIds);
  }

  private TaskView submitWorkflow(
      SessionReference session,
      String conversation,
      TaskSubmission submission,
      Long expectedSelectionRevision,
      DocumentWorkflowInput workflow) {
    ExecutionInputs options = ExecutionInputs.empty();
    Optional<TaskView> existing =
        store.admitted(
            session.ownerId(),
            conversation,
            submission.operationId(),
            submission.goal(),
            submission.kind(),
            List.of(workflow.contextId()),
            options,
            expectedSelectionRevision,
            workflow.digest());
    if (existing.isPresent()) {
      return existing.get();
    }
    DocumentWorkflowAdmission frozen = materials.freezeWorkflow(session.ownerId(), workflow);
    return store.enqueue(
        session,
        conversation,
        submission.operationId(),
        submission.goal(),
        submission.kind(),
        List.of(frozen.material()),
        options,
        expectedSelectionRevision,
        frozen.source());
  }

  public List<DocumentCandidate> contextDocuments(String query) {
    String owner = identity.capture().ownerId();
    // 查询只提供有界候选；知识模块仍按可信 owner 过滤文档。
    if (query == null || query.isBlank() || query.codePointCount(0, query.length()) > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Query searchQuery =
        Query.builder()
            .q(query.strip())
            .tag(null)
            .rootDocumentId(null)
            .updatedAfter(null)
            .after(null)
            .limit(10)
            .build();
    List<SearchHit> matches = search.search(owner, searchQuery);
    return matches.stream()
        .map(hit -> new DocumentCandidate(hit.documentId(), hit.title(), hit.snippet()))
        .toList();
  }

  public MaterialPage material(String task, String material, int offset) {
    String owner = identity.capture().ownerId();
    MaterialContent content = store.readMaterial(owner, task, material);
    return materials.page(owner, content, offset);
  }

  public com.donts.backend.agent.application.task.dto.StreamMessagePage messages(
      String task, String cursor) {
    String owner = identity.capture().ownerId();
    return store.messagePage(owner, task, cursor);
  }

  public TaskView steer(String task, String operationId, long revision, String instruction) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    String normalizedInstruction = TaskPolicy.goal(instruction);
    return store.steer(session, task, clientOperationId, revision, normalizedInstruction);
  }

  public TaskView edit(String task, String operationId, long revision, String goal) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    String normalizedGoal = TaskPolicy.goal(goal);
    return store.edit(session, task, clientOperationId, revision, normalizedGoal);
  }

  public TaskView resume(String task, String operationId, long revision) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    return store.resume(session, task, clientOperationId, revision);
  }

  public TaskView cancel(String id) {
    String ownerId = identity.capture().ownerId();
    return store.cancel(ownerId, id);
  }
}
