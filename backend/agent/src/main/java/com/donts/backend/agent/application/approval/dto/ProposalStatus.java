package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 审批提案的权威生命周期状态。
 */
@Getter
@RequiredArgsConstructor
public enum ProposalStatus {
  /**
   * 等待用户确认。
   */
  PENDING("pending", "等待用户确认"),
  /**
   * 外部操作执行中。
   */
  EXECUTING("executing", "外部操作执行中"),
  /**
   * 外部结果待核实。
   */
  UNKNOWN("unknown", "外部结果待核实"),
  /**
   * 已应用。
   */
  APPLIED("applied", "已应用"),
  /**
   * 已拒绝。
   */
  REJECTED("rejected", "已拒绝"),
  /**
   * 文档修订冲突。
   */
  CONFLICTED("conflicted", "文档修订冲突"),
  /**
   * 已过期。
   */
  EXPIRED("expired", "已过期"),
  /**
   * 已取消。
   */
  CANCELLED("cancelled", "已取消");

  /**
   * 持久化与公开协议沿用的稳定编码。
   */
  private final String code;

  /**
   * 提案状态的中文说明。
   */
  private final String desc;

  /**
   * 判断提案是否仍处于未落地的阻塞/进行态（待审批、执行中或结果待核实）。
   *
   * @return 仍未形成最终提案结果时返回 {@code true}
   */
  public boolean isUnresolved() {
    return this == PENDING || isInFlightExternalAction();
  }

  /** 外部写入正在执行，或其执行结果尚未核实。 */
  public boolean isInFlightExternalAction() {
    return this == EXECUTING || this == UNKNOWN;
  }

  /**
   * 将稳定编码解析为提案状态枚举。
   *
   * @param code 提案状态编码
   * @return 对应的提案状态
   */
  public static ProposalStatus fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 按稳定编码查找匹配的提案状态枚举。
   *
   * @param code 提案状态编码
   * @return 匹配的提案状态枚举，未匹配时返回空
   */
  public static Optional<ProposalStatus> findByCode(String code) {
    for (ProposalStatus status : values()) {
      if (status.code.equals(code)) {
        return Optional.of(status);
      }
    }
    return Optional.empty();
  }
}
