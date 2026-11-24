package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 外部 MCP 连接操作提案的强类型内容封装。
 *
 * @param action 不含凭据的冻结外部操作契约
 */
public record McpActionProposalContent(McpActionContent action) implements ProposalContent {
  public McpActionProposalContent {
    if (action == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.MCP_ACTION;
  }
}
