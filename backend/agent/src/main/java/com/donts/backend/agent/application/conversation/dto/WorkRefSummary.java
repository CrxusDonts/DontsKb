package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import lombok.Builder;

/**
 * 面向客户端、会话快照和长会话检索的统一工作对象引用摘要。
 *
 * @param ref 强类型封闭工作引用（含 refType 与打开对象所需身份版本）
 * @param title 面向用户与模型展示的可读标题
 * @param versionLabel 可读版本或修订标签（如 "v2"、"r5"），可为空
 * @param status 对象当前或最近已知状态编码，可为空
 * @param sourceTaskId 关联的来源任务标识，独立对象可为空
 * @param goalRevision 来源目标修订号，非任务专属对象可为 0
 * @param touchedAt 最近触达或更新时刻
 * @param sourceUrl 外部网页或链接收集卡片对应的原始公开 URL，可为空
 */
@Builder(toBuilder = true)
public record WorkRefSummary(
    WorkRef ref,
    String title,
    String versionLabel,
    String status,
    String sourceTaskId,
    long goalRevision,
    Instant touchedAt,
    String sourceUrl) {
  public WorkRefSummary {
    if (ref == null || title == null || title.isBlank() || goalRevision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    title = title.strip();
    sourceUrl = sourceUrl == null || sourceUrl.isBlank() ? null : sourceUrl.strip();
  }
}
