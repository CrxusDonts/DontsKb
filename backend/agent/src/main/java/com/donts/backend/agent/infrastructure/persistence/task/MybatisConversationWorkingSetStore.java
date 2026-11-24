package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 只读取持有者的会话可信工作引用事实，与任务领取共用会话锁。
 */
@Repository
@RequiredArgsConstructor
public class MybatisConversationWorkingSetStore implements ConversationWorkingSetStore {
  /** 会话行锁入口。 */
  private final ConversationMapper conversations;

  /** 会话任务投影查询入口。 */
  private final TaskMapper tasks;

  /** 工作集与冻结上下文持久化入口。 */
  private final ConversationWorkingSetMapper contexts;

  @Override
  public List<TaskView> tasks(String ownerId, String conversationId) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return tasks.tasks(conversationId).stream()
        .filter(row -> ownerId.equals(row.getOwnerId()))
        .map(TaskRow::view)
        .toList();
  }

  @Override
  public List<WorkRefSummary> productFacts(String ownerId, String conversationId) {
    return decodeSummaries(contexts.products(ownerId, conversationId));
  }

  @Override
  public List<WorkRefSummary> materialFacts(String ownerId, String conversationId) {
    return decodeSummaries(contexts.materials(ownerId, conversationId));
  }

  @Override
  public List<WorkRefSummary> documentReads(String ownerId, String conversationId) {
    return decodeSummaries(contexts.reads(ownerId, conversationId));
  }

  @Override
  public List<WorkRefSummary> outputFacts(String ownerId, String conversationId) {
    return decodeSummaries(contexts.outputs(ownerId, conversationId));
  }

  @Override
  public void recordRead(RunLease lease, String documentId, String title, long revision) {
    contexts.record(lease, documentId, title, revision);
  }

  @Override
  public Optional<FrozenConversationContext> frozen(
      String ownerId, String taskId, long goalRevision) {
    String json = contexts.frozen(ownerId, taskId, goalRevision);
    return json == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(json, FrozenConversationContext.class));
  }

  @Override
  public void freeze(
      String ownerId, String taskId, long goalRevision, FrozenConversationContext context) {
    contexts.freeze(ownerId, taskId, goalRevision, JsonUtils.toJson(context));
  }

  private List<WorkRefSummary> decodeSummaries(List<String> encoded) {
    return encoded.stream().map(json -> JsonUtils.fromJson(json, WorkRefSummary.class)).toList();
  }
}
