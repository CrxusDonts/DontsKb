package com.donts.backend.agent.application.serviceconfig.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum ToolServiceProvider {
  /** 网络检索服务。 */
  TAVILY("tavily"),
  /** 远端执行环境。 */
  E2B("e2b"),
  /** 受控技能链接与 GitHub 抓取的出站代理。 */
  OUTBOUND_PROXY("outbound_proxy");

  /** 稳定协议标识。 */
  private final String code;

  public static ToolServiceProvider fromCode(String code) {
    for (ToolServiceProvider provider : values()) {
      if (provider.code.equals(code)) {
        return provider;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
