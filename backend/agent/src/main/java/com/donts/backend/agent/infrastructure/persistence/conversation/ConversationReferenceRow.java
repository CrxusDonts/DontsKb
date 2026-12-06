package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import lombok.Builder;

/**
 * 会话级可引用工作对象索引行记录。
 *
 * @param id 索引行唯一标识
 * @param ownerId 可信账号标识
 * @param conversationId 所属会话标识
 * @param refType 工作对象类型编码
 * @param objectKey 同类型去重稳定对象键
 * @param sourceTaskId 来源任务标识，可为空
 * @param goalRevision 来源目标修订号
 * @param versionLabel 可读版本标签，可为空
 * @param title 可读标题
 * @param status 最近已知状态，可为空
 * @param refJson 强类型 WorkRef 序列化 JSON
 * @param touchedAt 最近触达时刻
 * @param shortHandle 会话级永久单调短句柄（如 {@code m1}/{@code d1}），可为空
 */
@Builder(toBuilder = true)
public record ConversationReferenceRow(
    String id,
    String ownerId,
    String conversationId,
    String refType,
    String objectKey,
    String sourceTaskId,
    long goalRevision,
    String versionLabel,
    String title,
    String status,
    String refJson,
    Instant touchedAt,
    String shortHandle) {
  /**
   * 转换为面向会话快照、工作集与搜索接口的公开引用摘要。
   *
   * @return 工作对象引用摘要
   */
  public WorkRefSummary summary() {
    WorkRef decodedRef = JsonUtils.fromJson(refJson, WorkRef.class);
    return WorkRefSummary.builder()
        .ref(decodedRef)
        .title(title)
        .versionLabel(versionLabel)
        .status(status)
        .sourceTaskId(sourceTaskId)
        .goalRevision(goalRevision)
        .touchedAt(touchedAt)
        .build();
  }
}
