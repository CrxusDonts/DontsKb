package com.donts.backend.agent.application.codeartifact.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 代码作品版本的发布状态。
 */
@Getter
@RequiredArgsConstructor
public enum CodeArtifactState {

  /**
   * 草稿已预留，等待接收声明文件。
   */
  PREPARING("preparing", "准备中"),

  /**
   * 作品版本已正式发布。
   */
  PUBLISHED("published", "已发布"),

  /**
   * 提交时发生基准版本并发冲突。
   */
  CONFLICT("conflict", "版本冲突"),

  /**
   * 版本已失效或被取代。
   */
  INVALIDATED("invalidated", "已失效");

  /**
   * 持久化及协议稳定状态码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;

  /**
   * 按稳定状态码查找代码作品状态。
   *
   * @param code 稳定状态码
   * @return 匹配的状态枚举
   */
  public static Optional<CodeArtifactState> findByCode(String code) {
    return Arrays.stream(values()).filter(state -> state.code.equals(code)).findFirst();
  }
}
