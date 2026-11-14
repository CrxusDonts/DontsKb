package com.donts.backend.agent.application.codeartifact.dto;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 代码作品支持的沙箱运行时。
 */
@Getter
@RequiredArgsConstructor
public enum CodeRuntime {

  /**
   * Python 运行时。
   */
  PYTHON("python", "Python 运行时"),

  /**
   * Node.js 运行时。
   */
  NODE("node", "Node.js 运行时");

  /**
   * 工具与校验共用的有序运行时编码列表。
   */
  public static final List<String> CODES =
      Arrays.stream(values()).map(CodeRuntime::getCode).toList();

  /**
   * 协议稳定运行时编码。
   */
  private final String code;

  /**
   * 中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码查找运行时枚举。
   *
   * @param code 运行时编码
   * @return 匹配的运行时
   */
  public static Optional<CodeRuntime> findByCode(String code) {
    return Arrays.stream(values()).filter(runtime -> runtime.code.equals(code)).findFirst();
  }
}
