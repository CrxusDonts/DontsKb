package com.donts.backend.agent.application.mcp.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 外部操作租约的工作模式。
 */
@Getter
@RequiredArgsConstructor
public enum ExternalActionMode {
  /**
   * 首次受控写入派发。
   */
  WRITE("write", "首次受控写入派发"),
  /**
   * 只读结果核实。
   */
  LOOKUP("lookup", "只读结果核实");

  /**
   * 持久化存储使用的工作模式编码。
   */
  private final String code;

  /**
   * 工作模式的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为外部操作模式枚举。
   *
   * @param code 模式编码
   * @return 对应的外部操作模式
   */
  public static ExternalActionMode fromCode(String code) {
    for (ExternalActionMode mode : values()) {
      if (mode.code.equals(code)) {
        return mode;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
