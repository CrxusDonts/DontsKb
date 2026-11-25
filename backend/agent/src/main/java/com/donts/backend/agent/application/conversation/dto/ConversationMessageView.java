package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 持久化会话消息的公开视图，统一承载用户输入、状态答复、澄清提问及任务关联记录。
 *
 * @param id 消息稳定标识
 * @param conversationId 所属会话标识
 * @param operationId 用户消息的幂等操作标识，助手消息为 null
 * @param turnStatus 异步首轮状态，非异步消息为 null
 * @param role 发送角色编码（user | assistant）
 * @param kind 消息分类编码（user_input | status_reply | clarification | task_link）
 * @param content 消息正文
 * @param action 用户提交的显式或自动路由动作编码，助手消息通常为 null
 * @param linkedTaskId 本条消息关联创建或路由到的任务标识，纯答复时为 null
 * @param targetTaskId 显式引导或恢复所指向的目标任务标识，可为 null
 * @param targetGoalRevision 显式引导或恢复锁定的目标修订号，可为 null
 * @param references 本条消息显式选中或引用的工作对象列表
 * @param usage 独立模型答复记录的用量与耗时元数据，未调用模型时为 null
 * @param createdAt 消息创建时刻
 */
@Builder(toBuilder = true)
public record ConversationMessageView(
    String id,
    String conversationId,
    String operationId,
    String turnStatus,
    String role,
    String kind,
    String content,
    String action,
    String linkedTaskId,
    String targetTaskId,
    Long targetGoalRevision,
    List<WorkRef> references,
    MessageUsageView usage,
    Instant createdAt) {
  public ConversationMessageView {
    references = references == null ? List.of() : List.copyOf(references);
  }
}
