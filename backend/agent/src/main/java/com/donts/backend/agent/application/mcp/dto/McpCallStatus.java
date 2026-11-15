package com.donts.backend.agent.application.mcp.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * MCP 只读工具调用审计记录的状态。
 */
@Getter
@RequiredArgsConstructor
public enum McpCallStatus {
  /**
   * 调用已登记开始。
   */
  STARTED("started", "调用已登记开始"),
  /**
   * 调用已成功。
   */
  SUCCEEDED("succeeded", "调用已成功"),
  /**
   * 调用已失败。
   */
  FAILED("failed", "调用已失败"),
  /**
   * 调用结果未知。
   */
  UNKNOWN("unknown", "调用结果未知");

  /**
   * 持久化审计使用的稳定编码。
   */
  private final String code;

  /**
   * 调用状态的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为调用状态枚举。
   *
   * @param code 调用状态编码
   * @return 对应的 MCP 调用状态
   */
  public static McpCallStatus fromCode(String code) {
    for (McpCallStatus status : values()) {
      if (status.code.equals(code)) {
        return status;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
