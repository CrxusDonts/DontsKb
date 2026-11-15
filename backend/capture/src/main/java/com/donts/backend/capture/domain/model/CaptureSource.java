package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集来源入口，稳定编码用于持久化及协议，不依赖枚举名称。
 */
@Getter
@RequiredArgsConstructor
public enum CaptureSource {
  /**
   * 网页工作区。
   */
  WEB("web", "网页工作区"),
  /**
   * 命令行。
   */
  CLI("cli", "命令行"),
  /**
   * 浏览器扩展。
   */
  EXTENSION("extension", "浏览器扩展"),
  /**
   * 个人助手受控写入。
   */
  AGENT("agent", "个人助手");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 业务状态的中文含义。
   */
  private final String desc;

  public static CaptureSource fromCode(String code) {
    for (CaptureSource value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
