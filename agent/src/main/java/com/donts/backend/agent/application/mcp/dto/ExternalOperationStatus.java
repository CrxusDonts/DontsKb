package com.donts.backend.agent.application.mcp.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 持久化外部操作队列的生命周期状态。
 */
@Getter
@RequiredArgsConstructor
public enum ExternalOperationStatus {
  /**
   * 排队待派发。
   */
  QUEUED("queued", "排队待派发"),
  /**
   * 派发或核实中。
   */
  DISPATCHING("dispatching", "派发或核实中"),
  /**
   * 结果未知待核实。
   */
  UNKNOWN("unknown", "结果未知待核实"),
  /**
   * 排队待只读核实。
   */
  CHECKING("checking", "排队待只读核实"),
  /**
   * 远端已生效。
   */
  APPLIED("applied", "远端已生效"),
  /**
   * 远端或派发前已拒绝。
   */
  REJECTED("rejected", "远端或派发前已拒绝");

  /**
   * 持久化存储使用的稳定编码。
   */
  private final String code;

  /**
   * 外部操作状态的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为外部操作状态枚举。
   *
   * @param code 外部操作状态编码
   * @return 对应的外部操作状态
   */
  public static ExternalOperationStatus fromCode(String code) {
    for (ExternalOperationStatus status : values()) {
      if (status.code.equals(code)) {
        return status;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
