package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 持久化会话消息的公开视图，统一承载用户输入及状态答复记录。
 *
 * @param id 消息稳定标识
 * @param conversationId 所属会话标识
 * @param operationId 用户消息的幂等操作标识，助手消息为 null
 * @param role 发送角色编码（user | assistant | system）
 * @param kind 消息分类编码（user_input | status_reply | fork_history | compaction_summary）
 * @param content 消息正文
 * @param action 用户提交的显式或自动路由动作编码，助手消息通常为 null
 * @param linkedTaskId 本条消息关联创建或路由到的任务标识，纯答复时为 null
 * @param targetTaskId 显式引导或恢复所指向的目标任务标识，可为 null
 * @param targetGoalRevision 显式引导或恢复锁定的目标修订号，可为 null
 * @param sentReferences 已核验的发送快照，历史消息可能为空
 * @param references 本条消息显式选中或引用的工作对象列表
 * @param compactionMeta 仅 {@code kind=compaction_summary} 时携带的压缩元数据，其余消息为 null
 * @param createdAt 消息创建时刻
 */
@Builder(toBuilder = true)
public record ConversationMessageView(
    String id,
    String conversationId,
    String operationId,
    String role,
    String kind,
    String content,
    String action,
    String linkedTaskId,
    String targetTaskId,
    Long targetGoalRevision,
    List<WorkRef> references,
    List<SentReference> sentReferences,
    ConversationCompactionMeta compactionMeta,
    Instant createdAt) {
  public ConversationMessageView {
    sentReferences = sentReferences == null ? List.of() : List.copyOf(sentReferences);
    references = references == null ? List.of() : List.copyOf(references);
  }
}
