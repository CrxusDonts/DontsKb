package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * @param id              产品运行标识
 * @param ownerId         可信归属
 * @param taskId          原任务
 * @param agentRunId      当前任务租约运行
 * @param goalRevision    冻结目标
 * @param fencing         租约隔离令牌
 * @param epoch           预算轮次
 * @param templateId      受理时冻结模板
 * @param credentialVersion 原供应商不可变版本
 * @param operationId     唯一创建操作
 * @param status          创建、运行、关闭与未知状态
 * @param remoteId        原远端标识，无令牌
 * @param sealedState     加密SDK连接状态，不能用于HTTP或框架checkpoint
 * @param deadline        当前实例确认期限
 * @param taskDeadline    本轮任务绝对期限，旧记录为空
 * @param checkpointId    最后有效检查点
 * @param outcome         安全执行/收尾原因
 * @param executionStatus 最后命令状态
 * @param revision        行CAS修订
 * @param conversationId   所属会话标识（用于同会话热续接）
 * @param idleUntil        热保持截止时间
 * @param allowInternet    本次实例是否开启出网权限
 * @param reusedFromRunId  热续接来源沙箱运行标识
 * @param creationSettleAt 创建丢响应后的最长核实窗口截止时间，历史空值按 deadline+5s 处理
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxRun(
    String id,
    String ownerId,
    String taskId,
    String agentRunId,
    long goalRevision,
    long fencing,
    int epoch,
    String templateId,
    String credentialVersion,
    String operationId,
    String status,
    String remoteId,
    String sealedState,
    Instant deadline,
    Instant taskDeadline,
    String checkpointId,
    String outcome,
    String executionStatus,
    long revision,
    String conversationId,
    Instant idleUntil,
    Boolean allowInternet,
    String reusedFromRunId,
    Instant creationSettleAt) {
  public SandboxRun {
    allowInternet = Boolean.TRUE.equals(allowInternet);
  }

  @Override
  public String toString() {
    return "SandboxRun[id=" + id + ", status=" + status + ", state=REDACTED]";
  }

  public static class SandboxRunBuilder {
    @Override
    public String toString() {
      return "SandboxRunBuilder[REDACTED]";
    }
  }
}
