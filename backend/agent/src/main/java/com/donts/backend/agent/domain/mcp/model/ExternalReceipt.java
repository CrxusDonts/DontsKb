package com.donts.backend.agent.domain.mcp.model;

import lombok.Builder;

/**
 * 与原批准调用及原生返回值绑定的操作结果。
 *
 * @param operationId 本地提案标识，不发送给远端
 * @param status      当前处理状态的稳定字符串编码
 * @param inputHash   规范化调用参数的 SHA-256 摘要
 * @param targetId    冻结的连接标识
 * @param revision    保留给通用回执的修订值
 * @param resultHash  安全投影的 SHA-256 摘要
 * @param result 标准工具响应的有界安全投影
 */
@Builder
public record ExternalReceipt(
    String operationId,
    String status,
    String inputHash,
    String targetId,
    Long revision,
    String resultHash,
    McpToolResult result) {

  /**
   * 解析外部回执状态枚举。
   *
   * @return 外部回执状态枚举
   */
  public ExternalReceiptStatus statusEnum() {
    return ExternalReceiptStatus.fromCode(status);
  }
}
