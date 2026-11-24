package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 面向用户的结构化澄清或确认提案的强类型内容封装。
 *
 * @param prompt 问题定义与选项集合
 */
public record UserInputProposalContent(UserInputContent prompt) implements ProposalContent {
  public UserInputProposalContent {
    if (prompt == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.USER_INPUT;
  }
}
