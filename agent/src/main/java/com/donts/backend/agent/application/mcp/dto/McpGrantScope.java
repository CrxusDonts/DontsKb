package com.donts.backend.agent.application.mcp.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * MCP 工具会话授权的资源范围分类。
 */
@Getter
@RequiredArgsConstructor
public enum McpGrantScope {
  /**
   * 只读工具连接会话授权。
   */
  READ_ONLY("read-only-connection", "只读工具连接会话授权"),
  /**
   * 受控写入仅提案连接授权。
   */
  PROPOSAL_ONLY("proposal-only-connection", "受控写入仅提案连接授权");

  /**
   * 持久化存储与公开授权视图使用的稳定编码。
   */
  private final String code;

  /**
   * 授权范围的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为授权范围枚举。
   *
   * @param code 授权范围编码
   * @return 对应的授权范围
   */
  public static McpGrantScope fromCode(String code) {
    for (McpGrantScope scope : values()) {
      if (scope.code.equals(code)) {
        return scope;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
