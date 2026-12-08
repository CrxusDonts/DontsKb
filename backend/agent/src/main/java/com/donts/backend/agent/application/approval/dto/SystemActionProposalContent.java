package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 通用系统操作提案内容变体。
 *
 * @param payload 冻结的系统操作审阅详情与执行参数载荷
 */
public record SystemActionProposalContent(SystemActionPayload payload) implements ProposalContent {
  public SystemActionProposalContent {
    if (payload == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.SYSTEM_ACTION;
  }
}
