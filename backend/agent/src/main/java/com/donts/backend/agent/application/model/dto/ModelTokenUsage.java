package com.donts.backend.agent.application.model.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * 不含第三方 SDK 类型的模型单次调用用量值对象，用于预算结算与独立会话消息用量统计。
 *
 * @param inputTokens 输入 token 数
 * @param outputTokens 输出 token 数
 * @param cachedTokens 命中提示缓存的输入 token 数
 */
public record ModelTokenUsage(int inputTokens, int outputTokens, int cachedTokens) {
  /**
   * 校验本次模型用量是否完整可信（非负且缓存命中数不超过总输入数）。
   *
   * @return 可用于正式预算结算时返回 true
   */
  @JsonIgnore
  public boolean isTrustworthy() {
    return inputTokens >= 0
        && outputTokens >= 0
        && cachedTokens >= 0
        && cachedTokens <= inputTokens;
  }
}
