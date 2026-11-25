package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.MessageUsageView;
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
 * @param operationId 幂等操作标识，助手消息可为空
 * @param turnStatus 异步首轮状态
 * @param role 发送角色编码
 * @param kind 消息分类编码
 * @param content 消息正文
 * @param action 路由动作编码，可为空
 * @param targetTaskId 显式目标任务标识，可为空
 * @param targetGoalRevision 显式目标修订号，可为空
 * @param linkedTaskId 关联任务标识，可为空
 * @param referencesJson 关联工作引用数组 JSON
 * @param requestFingerprint 规范化请求指纹，可为空
 * @param modelId 独立模型答复使用的模型标识，可为空
 * @param inputTokens 输入 token 数，可为空
 * @param outputTokens 输出 token 数，可为空
 * @param cachedTokens 缓存命中 token 数，可为空
 * @param latencyMillis 答复耗时（毫秒），可为空
 * @param createdAt 创建时刻
 */
@Builder(toBuilder = true)
public record ConversationMessageRow(
    String id,
    String conversationId,
    String ownerId,
    String operationId,
    String turnStatus,
    String role,
    String kind,
    String content,
    String action,
    String targetTaskId,
    Long targetGoalRevision,
    String linkedTaskId,
    String referencesJson,
    String requestFingerprint,
    String modelId,
    Integer inputTokens,
    Integer outputTokens,
    Integer cachedTokens,
    Long latencyMillis,
    Instant createdAt) {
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
    MessageUsageView usage =
        modelId == null
                && inputTokens == null
                && outputTokens == null
                && cachedTokens == null
                && latencyMillis == null
            ? null
            : new MessageUsageView(modelId, inputTokens, outputTokens, cachedTokens, latencyMillis);
    return ConversationMessageView.builder()
        .id(id)
        .conversationId(conversationId)
        .operationId(operationId)
        .turnStatus(turnStatus)
        .role(role)
        .kind(kind)
        .content(content)
        .action(action)
        .linkedTaskId(linkedTaskId)
        .targetTaskId(targetTaskId)
        .targetGoalRevision(targetGoalRevision)
        .references(refs)
        .usage(usage)
        .createdAt(createdAt)
        .build();
  }
}
