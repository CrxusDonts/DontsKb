package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 修改既有知识页面提案的强类型内容封装。
 *
 * @param documentId 目标知识文档标识
 * @param payload 冻结的原生正文变更计划与预览内容
 */
public record DocumentEditContent(String documentId, EditProposalContent payload)
    implements ProposalContent {
  public DocumentEditContent {
    if (documentId == null || documentId.isBlank() || payload == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    documentId = documentId.strip();
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.DOCUMENT_EDIT;
  }
}
