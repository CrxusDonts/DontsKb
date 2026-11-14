package com.donts.backend.agent.application.codeskill.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 个人代码技能的可用状态。
 */
@Getter
@RequiredArgsConstructor
public enum CodeSkillStatus {

  /**
   * 技能当前有效且可绑定执行。
   */
  ACTIVE("active", "有效"),

  /**
   * 技能已撤销，不可再绑定执行。
   */
  REVOKED("revoked", "已撤销");

  /**
   * 持久化及协议稳定状态码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;

  /**
   * 按稳定状态码查找代码技能状态。
   *
   * @param code 稳定状态码
   * @return 匹配的状态枚举
   */
  public static Optional<CodeSkillStatus> findByCode(String code) {
    return Arrays.stream(values()).filter(status -> status.code.equals(code)).findFirst();
  }
}
