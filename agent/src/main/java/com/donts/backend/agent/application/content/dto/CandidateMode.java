package com.donts.backend.agent.application.content.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonValue;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 知识文档候选的操作模式。
 */
@Getter
@RequiredArgsConstructor
public enum CandidateMode {
  /**
   * 新建知识页面候选。
   */
  CREATE("create", "新建知识页面候选"),

  /**
   * 修改知识页面候选。
   */
  EDIT("edit", "修改知识页面候选");

  /**
   * 候选协议编码，与既有输入指纹保持一致。
   */
  @JsonValue private final String code;

  /**
   * 候选模式的中文说明。
   */
  private final String desc;

  /**
   * 按编码查找候选操作模式。
   *
   * @param code 候选模式编码
   * @return 匹配的模式枚举
   */
  public static Optional<CandidateMode> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (CandidateMode mode : values()) {
      if (mode.code.equals(code)) {
        return Optional.of(mode);
      }
    }
    return Optional.empty();
  }

  /**
   * 解析候选操作模式，未知编码按非法输入拒绝。
   *
   * @param code 候选模式编码
   * @return 对应的候选模式
   */
  public static CandidateMode fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }
}
