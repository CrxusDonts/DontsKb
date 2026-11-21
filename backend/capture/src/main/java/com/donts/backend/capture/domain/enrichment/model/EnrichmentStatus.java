package com.donts.backend.capture.domain.enrichment.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集卡片异步 AI 理解状态。
 */
@Getter
@RequiredArgsConstructor
public enum EnrichmentStatus {
  /**
   * 等待 AI 理解任务处理。
   */
  PENDING("pending", "待理解"),
  /**
   * AI 理解已完成。
   */
  READY("ready", "已完成"),
  /**
   * 未配置模型或未启用 AI 理解扩展，已跳过。
   */
  SKIPPED("skipped", "已跳过"),
  /**
   * AI 理解执行失败。
   */
  FAILED("failed", "理解失败");

  /**
   * 持久化和协议使用的稳定小写编码。
   */
  private final String code;

  /**
   * 状态中文含义。
   */
  private final String desc;

  public static EnrichmentStatus fromCode(String code) {
    for (EnrichmentStatus value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
