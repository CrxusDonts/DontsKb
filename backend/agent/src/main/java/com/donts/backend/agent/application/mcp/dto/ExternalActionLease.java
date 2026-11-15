package com.donts.backend.agent.application.mcp.dto;

import lombok.Builder;

/**
 * 外部操作执行者持有的可信租约。
 *
 * @param proposalId    待执行或核实的已批准提案标识
 * @param ownerId       可信执行身份所对应的账号标识
 * @param taskId        所属任务标识
 * @param connectionId  所属 MCP 连接标识
 * @param sessionDigest 原始授权会话的不可逆摘要，不是会话凭据
 * @param fencing       持久化租约的隔离令牌，拒绝失租执行者写入
 * @param mode          执行或只读核实的工作模式编码
 */
@Builder
public record ExternalActionLease(
    String proposalId,
    String ownerId,
    String taskId,
    String connectionId,
    String sessionDigest,
    long fencing,
    String mode) {

  /**
   * 解析外部动作执行模式枚举。
   *
   * @return 外部动作执行模式枚举
   */
  public ExternalActionMode actionMode() {
    return ExternalActionMode.fromCode(mode);
  }
}
