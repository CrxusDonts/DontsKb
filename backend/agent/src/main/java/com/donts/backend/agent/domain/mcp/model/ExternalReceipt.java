package com.donts.backend.agent.domain.mcp.model;

/**
 * 外部系统返回的操作核实结果。
 *
 * @param operationId 服务端提供给外部工具的操作标识，必须与原提案身份匹配
 * @param status      当前处理状态的稳定字符串编码
 * @param inputHash   规范化调用参数的 SHA-256 摘要
 * @param targetId    权威回执中的目标标识，未应用时可为 null
 * @param revision    外部权威结果修订号，未应用时可为 null
 * @param resultHash  权威结果的 SHA-256 摘要，未应用时可为 null
 */
public record ExternalReceipt(
    String operationId,
    String status,
    String inputHash,
    String targetId,
    Long revision,
    String resultHash) {

  /**
   * 解析外部回执状态枚举。
   *
   * @return 外部回执状态枚举
   */
  public ExternalReceiptStatus statusEnum() {
    return ExternalReceiptStatus.fromCode(status);
  }
}
