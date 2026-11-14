package com.donts.backend.agent.application.mcp.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 服务端部署策略判定的 MCP 工具风险分级。
 */
@Getter
@RequiredArgsConstructor
public enum McpToolRisk {
  /**
   * 只读查询。
   */
  READ("read", "只读查询"),
  /**
   * 低风险受控写入。
   */
  LOW("low", "低风险受控写入"),
  /**
   * 内容变更受控写入。
   */
  CONTENT("content", "内容变更受控写入"),
  /**
   * 高风险受控写入。
   */
  HIGH("high", "高风险受控写入"),
  /**
   * 禁止调用。
   */
  DENIED("denied", "禁止调用");

  /**
   * 目录快照与部署配置使用的稳定编码。
   */
  private final String code;

  /**
   * 工具风险分级的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为 MCP 工具风险枚举。
   *
   * @param code 风险编码
   * @return 对应的工具风险分级
   */
  public static McpToolRisk fromCode(String code) {
    for (McpToolRisk risk : values()) {
      if (risk.code.equals(code)) {
        return risk;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /**
   * 查找匹配的已知风险分级；未知值返回空，由调用方按拒绝策略处理。
   *
   * @param code 风险编码
   * @return 匹配的风险枚举
   */
  public static Optional<McpToolRisk> findByCode(String code) {
    for (McpToolRisk risk : values()) {
      if (risk.code.equals(code)) {
        return Optional.of(risk);
      }
    }
    return Optional.empty();
  }
}
