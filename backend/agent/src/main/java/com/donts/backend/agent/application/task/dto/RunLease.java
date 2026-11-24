package com.donts.backend.agent.application.task.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Builder;

/**
 * 轻量级可信执行身份与持久化租约围栏，仅承载一次运行期间保持不变的隔离凭据。
 * 所有数据库写操作、预算扣减、流写入与工具调用只接收本对象，不携带聊天历史或模型输入。
 *
 * @param runId 本次运行的稳定唯一标识
 * @param taskId 所属任务标识
 * @param conversationId 所属会话标识
 * @param ownerId 可信执行账号标识
 * @param sessionDigest 授权本次执行的设备会话摘要，非原始凭据
 * @param fencing 持久化隔离令牌，拒绝失租执行者迟到写入
 * @param goalRevision 启动本次运行时锁定的目标修订号
 */
@Builder(toBuilder = true)
public record RunLease(
    String runId,
    String taskId,
    String conversationId,
    String ownerId,
    String sessionDigest,
    long fencing,
    long goalRevision) {
  public RunLease {
    if (fencing < 0 || goalRevision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
