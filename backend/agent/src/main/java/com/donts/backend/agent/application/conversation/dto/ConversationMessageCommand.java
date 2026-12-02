package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.List;
import lombok.Builder;

/**
 * 持久化一条会话消息的内部写入命令，支持按 operationId 幂等写入与指纹校验。
 *
 * @param id 消息唯一标识，为空时由存储层自动分配 UUID
 * @param conversationId 所属会话标识
 * @param ownerId 可信账号标识
 * @param operationId 幂等操作标识（用户消息必填，助手衍生消息可为空）
 * @param role 发送角色枚举
 * @param kind 消息分类枚举
 * @param content 消息正文（UTF-8 不超过 65536 字节）
 * @param action 路由动作枚举，可为空
 * @param targetTaskId 显式目标任务标识，可为空
 * @param targetGoalRevision 显式目标修订号，可为空
 * @param linkedTaskId 关联的任务标识，可为空
 * @param sentReferences 已核验的发送快照，历史消息可能为空
 * @param references 消息附带的工作引用列表
 * @param requestFingerprint 规范化请求指纹（SHA-256），用于操作键冲突核对
 */
@Builder(toBuilder = true)
public record ConversationMessageCommand(
    String id,
    String conversationId,
    String ownerId,
    String operationId,
    ConversationMessageRole role,
    ConversationMessageKind kind,
    String content,
    ConversationMessageAction action,
    String targetTaskId,
    Long targetGoalRevision,
    String linkedTaskId,
    List<WorkRef> references,
    List<SentReference> sentReferences,
    String requestFingerprint) {
  public ConversationMessageCommand {
    sentReferences = sentReferences == null ? List.of() : List.copyOf(sentReferences);
    references = references == null ? List.of() : List.copyOf(references);
  }
}
