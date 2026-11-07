package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.DocumentCandidate;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskSubmission;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.Query;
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
  private final TaskStore store;

  /**
   * 模型信息与任务执行端口。
   */
  private final AgentEngine engine;

  /**
   * 材料冻结、持久化与读取用例。
   */
  private final KnowledgeMaterials materials;

  /**
   * 知识模块公开的搜索入口，不访问知识仓储内部实现。
   */
  private final KnowledgeSearchApi search;

  public List<ModelView> models() {
    identity.capture();
    return List.of(engine.model());
  }

  public ConversationView create(String operationId) {
    return store.createConversation(identity.capture().ownerId(), operation(operationId));
  }

  public List<ConversationView> conversations() {
    return store.conversations(identity.capture().ownerId());
  }

  public ConversationSnapshot snapshot(String id) {
    return store.snapshot(identity.capture().ownerId(), id);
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
    // 1. 捕获可信身份并规范化完整输入，后续归属和幂等判断只使用此快照。
    SessionReference session = identity.capture();
    TaskSubmission submission =
        TaskSubmission.normalize(operationId, goal, kind, contextDocumentIds, contextCaptureIds);

    // 2. 优先回放已接纳的相同操作；重试不依赖当前模型可用性，也不重复读取外部材料。
    Optional<TaskView> existing =
        store.admitted(
            session.ownerId(),
            id,
            submission.operationId(),
            submission.goal(),
            submission.kind().getCode(),
            submission.contextIds());
    if (existing.isPresent()) {
      return existing.get();
    }

    // 3. 新任务才检查模型并冻结当前材料快照，最后由存储端口原子接纳任务。
    if (!engine.model().available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    List<MaterialContent> context =
        submission.contextIds().stream()
            .map(doc -> materials.freeze(session.ownerId(), doc))
            .toList();
    return store.enqueue(
        session,
        id,
        submission.operationId(),
        submission.goal(),
        engine.model(),
        submission.kind().getCode(),
        context);
  }

  public List<DocumentCandidate> contextDocuments(String query) {
    String owner = identity.capture().ownerId();
    // 查询只提供有界候选；知识模块仍按可信 owner 过滤文档。
    if (query == null || query.isBlank() || query.codePointCount(0, query.length()) > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return search.search(owner, new Query(query.strip(), null, null, null, null, 10)).stream()
        .map(hit -> new DocumentCandidate(hit.documentId(), hit.title(), hit.snippet()))
        .toList();
  }

  public MaterialPage material(String task, String material, int offset) {
    String owner = identity.capture().ownerId();
    return materials.page(owner, store.readMaterial(owner, task, material), offset);
  }

  public TaskView steer(String task, String operationId, long revision, String instruction) {
    return store.steer(
        identity.capture(), task, operation(operationId), revision, TaskPolicy.goal(instruction));
  }

  public TaskView edit(String task, String operationId, long revision, String goal) {
    return store.edit(
        identity.capture(), task, operation(operationId), revision, TaskPolicy.goal(goal));
  }

  public TaskView resume(String task, String operationId, long revision) {
    return store.resume(identity.capture(), task, operation(operationId), revision);
  }

  public TaskView cancel(String id) {
    return store.cancel(identity.capture().ownerId(), id);
  }

  private static String operation(String id) {
    try {
      return UUID.fromString(id).toString();
    } catch (RuntimeException error) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
