package com.donts.backend.knowledge.domain.importexport.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 导入操作的稳定业务状态；协议只使用小写code。
 */
@Getter
@RequiredArgsConstructor
public enum ImportState {
  /**
   * 已登记操作，正在上传资源，尚未原子提交页面。
   */
  UPLOADING("uploading", "正在上传"),
  /**
   * 导入失败，保留全部已确认上传资源以便检查。
   */
  FAILED("failed", "导入失败"),
  /**
   * 整批页面与完成回执已在同一事务提交。
   */
  COMPLETED("completed", "导入完成");

  /**
   * 持久化与HTTP采用的稳定编码。
   */
  private final String code;

  /**
   * 当前状态的中文含义。
   */
  private final String desc;

  public static ImportState fromCode(String code) {
    for (ImportState state : values()) {
      if (state.code.equals(code)) {
        return state;
      }
    }
    throw ExchangeLimits.invalid();
  }
}
