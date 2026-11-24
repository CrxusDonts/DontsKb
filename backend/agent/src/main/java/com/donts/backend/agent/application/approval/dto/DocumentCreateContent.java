package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 新建知识页面提案的强类型内容封装。
 *
 * @param payload 经过校验的新建页面冻结输入
 */
public record DocumentCreateContent(CreateProposalContent payload) implements ProposalContent {
  public DocumentCreateContent {
    if (payload == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.DOCUMENT_CREATE;
  }
}
