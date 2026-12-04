package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionMeta;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.SentReference;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 持久化会话消息行记录，负责与公开视图及 JSON 引用列表之间的边界转换。
 *
 * @param id 消息标识
 * @param conversationId 所属会话标识
 * @param ownerId 可信账号标识
 * @param operationId 幂等操作标识，助手或系统消息可为空
 * @param role 发送角色编码
 * @param kind 消息分类编码
 * @param content 消息正文
 * @param action 路由动作编码，可为空
 * @param targetTaskId 显式目标任务标识，可为空
 * @param targetGoalRevision 显式目标修订号，可为空
 * @param linkedTaskId 关联任务标识，可为空
 * @param referencesJson 关联工作引用数组 JSON
 * @param sentReferencesJson 消息发送时经核验的引用用途与标题快照
 * @param requestFingerprint 规范化请求指纹，可为空
 * @param createdAt 创建时刻
 * @param compactedTurns 左联压缩记录的涵盖轮次数，非压缩消息为 null
 * @param sourceChars 左联压缩记录的压缩前源字符数，非压缩消息为 null
 * @param summaryChars 左联压缩记录的摘要字符数，非压缩消息为 null
 * @param compactionInstruction 左联压缩记录的可选保留重点说明，可为 null
 */
@Builder(toBuilder = true)
public record ConversationMessageRow(
    String id,
    String conversationId,
    String ownerId,
    String operationId,
    String role,
    String kind,
    String content,
    String action,
    String targetTaskId,
    Long targetGoalRevision,
    String linkedTaskId,
    String referencesJson,
    String sentReferencesJson,
    String requestFingerprint,
    Instant createdAt,
    Integer compactedTurns,
    Integer sourceChars,
    Integer summaryChars,
    String compactionInstruction) {
  /**
   * 转换为面向客户端与快照的公开会话消息视图。
   *
   * @return 会话消息公开视图
   */
  public ConversationMessageView view() {
    List<WorkRef> refs =
        referencesJson == null || referencesJson.isBlank()
            ? List.of()
            : List.of(JsonUtils.fromJson(referencesJson, WorkRef[].class));
    List<SentReference> sent =
        sentReferencesJson == null
            ? List.of()
            : List.of(JsonUtils.fromJson(sentReferencesJson, SentReference[].class));
    ConversationCompactionMeta meta =
        compactedTurns == null || sourceChars == null || summaryChars == null
            ? null
            : new ConversationCompactionMeta(
                compactedTurns, sourceChars, summaryChars, compactionInstruction);
    return ConversationMessageView.builder()
        .id(id)
        .conversationId(conversationId)
        .operationId(operationId)
        .role(role)
        .kind(kind)
        .content(content)
        .action(action)
        .linkedTaskId(linkedTaskId)
        .targetTaskId(targetTaskId)
        .targetGoalRevision(targetGoalRevision)
        .references(refs)
        .sentReferences(sent)
        .compactionMeta(meta)
        .createdAt(createdAt)
        .build();
  }
}
