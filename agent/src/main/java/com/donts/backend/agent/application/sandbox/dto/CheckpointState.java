package com.donts.backend.agent.application.sandbox.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 工作区检查点的持久化和清理状态。
 */
@Getter
@RequiredArgsConstructor
public enum CheckpointState {

  /**
   * 正在生成并上传归档。
   */
  PREPARING("preparing", "准备中"),

  /**
   * 检查点已保存且可恢复。
   */
  SAVED("saved", "已保存"),

  /**
   * 正在执行过期清理。
   */
  EXPIRING("expiring", "清理中"),

  /**
   * 检查点已过期清理。
   */
  EXPIRED("expired", "已过期");

  /**
   * 持久化稳定状态码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;

  /**
   * 按稳定状态码查找检查点状态。
   *
   * @param code 稳定状态码
   * @return 匹配的检查点状态
   */
  public static Optional<CheckpointState> findByCode(String code) {
    return Arrays.stream(values()).filter(state -> state.code.equals(code)).findFirst();
  }
}
