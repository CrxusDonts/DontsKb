package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import lombok.Builder;

/**
 * 服务端签发并冻结在某次运行上下文中的可见短引用句柄；模型仅能通过短句柄请求 {@code read_ref}，裸 UUID 不构成权限。
 *
 * @param handle 服务端签发的确定性短句柄（如 m1、d2、o3、c4、p5、t6）
 * @param ref 对应的强类型工作引用
 * @param title 面向模型与用户展示的可读标题
 * @param versionLabel 可读版本标签，可为空
 * @param status 对象最近已知状态，可为空
 * @param sourceTaskId 关联来源任务标识，可为空
 * @param goalRevision 来源目标修订号
 * @param touchedAt 最近触达时刻
 * @param sourceUrl 外部网页或链接卡片对应的原始公开 URL，可为空
 */
@Builder(toBuilder = true)
public record VisibleWorkRef(
    String handle,
    WorkRef ref,
    String title,
    String versionLabel,
    String status,
    String sourceTaskId,
    long goalRevision,
    Instant touchedAt,
    String sourceUrl) {
  public VisibleWorkRef {
    if (handle == null
        || handle.isBlank()
        || ref == null
        || title == null
        || title.isBlank()
        || goalRevision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    handle = handle.strip();
    title = title.strip();
    sourceUrl = sourceUrl == null || sourceUrl.isBlank() ? null : sourceUrl.strip();
  }

  /**
   * 剥离本轮临时短句柄，转换为跨轮复用的公开引用摘要。
   *
   * @return 工作对象引用摘要
   */
  public WorkRefSummary toSummary() {
    return WorkRefSummary.builder()
        .ref(ref)
        .title(title)
        .versionLabel(versionLabel)
        .status(status)
        .sourceTaskId(sourceTaskId)
        .goalRevision(goalRevision)
        .touchedAt(touchedAt)
        .sourceUrl(sourceUrl)
        .build();
  }
}
