package com.donts.backend.agent.application.approval.dto;

/** 冻结 MCP 访问申请。
 * @param access 用户核对的请求信息
 */
public record McpAccessProposalContent(McpAccessDetail access) implements ProposalContent {
  @Override
  public ProposalKind kind() {
    return ProposalKind.MCP_ACCESS;
  }
}
