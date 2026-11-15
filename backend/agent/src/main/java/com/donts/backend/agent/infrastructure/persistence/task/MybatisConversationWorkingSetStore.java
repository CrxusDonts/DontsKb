package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 只读取持有者的会话事实，与任务领取共用会话锁。 */
@Repository
@RequiredArgsConstructor
public class MybatisConversationWorkingSetStore implements ConversationWorkingSetStore {
  /** 会话事实查询。 */
  private final AgentMapper mapper;

  /** 工作集持久化。 */
  private final ConversationWorkingSetMapper contexts;

  @Override
  public java.util.List<com.donts.backend.agent.application.conversation.dto.WorkingSetEntry>
      productFacts(String owner, String conversation) {
    return contexts.products(owner, conversation).stream()
        .map(
            json ->
                com.donts.backend.common.json.JsonUtils.fromJson(
                    json,
                    com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.class))
        .toList();
  }

  @Override
  public List<TaskView> tasks(String owner, String conversation) {
    if (mapper.lockConversation(owner, conversation) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return mapper.tasks(conversation).stream()
        .filter(row -> owner.equals(row.getOwnerId()))
        .map(TaskRow::view)
        .toList();
  }

  @Override
  public java.util.List<com.donts.backend.agent.application.conversation.dto.WorkingSetEntry>
      materialFacts(String owner, String conversation) {
    return contexts.materials(owner, conversation).stream()
        .map(
            json ->
                com.donts.backend.common.json.JsonUtils.fromJson(
                    json,
                    com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.class))
        .toList();
  }

  @Override
  public java.util.List<com.donts.backend.agent.application.conversation.dto.WorkingSetEntry>
      documentReads(String owner, String conversation) {
    return contexts.reads(owner, conversation).stream()
        .map(
            json ->
                com.donts.backend.common.json.JsonUtils.fromJson(
                    json,
                    com.donts.backend.agent.application.conversation.dto.WorkingSetEntry.class))
        .toList();
  }

  @Override
  public void recordRead(
      com.donts.backend.agent.application.task.dto.ExecutionLease lease,
      String document,
      String title,
      long revision) {
    contexts.record(lease, document, title, revision);
  }

  @Override
  public java.util.Optional<
          com.donts.backend.agent.application.conversation.dto.FrozenConversationContext>
      frozen(String owner, String task, long goal) {
    String json = contexts.frozen(owner, task, goal);
    return json == null
        ? java.util.Optional.empty()
        : java.util.Optional.of(
            com.donts.backend.common.json.JsonUtils.fromJson(
                json,
                com.donts.backend.agent.application.conversation.dto.FrozenConversationContext
                    .class));
  }

  @Override
  public void freeze(
      String owner,
      String task,
      long goal,
      com.donts.backend.agent.application.conversation.dto.FrozenConversationContext context) {
    contexts.freeze(owner, task, goal, com.donts.backend.common.json.JsonUtils.toJson(context));
  }
}
