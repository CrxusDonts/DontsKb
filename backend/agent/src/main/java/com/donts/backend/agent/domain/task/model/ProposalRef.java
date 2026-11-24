package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向审批或用户澄清提案的只读引用；查看与批准仍由各自入口分别执行。
 *
 * @param proposalId 提案稳定标识
 * @param proposalKind 提案业务类型编码
 * @param targetId 提案作用的目标对象标识，可为空
 */
public record ProposalRef(String proposalId, String proposalKind, String targetId)
    implements WorkRef {
  public ProposalRef {
    if (proposalId == null
        || proposalId.isBlank()
        || proposalKind == null
        || proposalKind.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    proposalId = proposalId.strip();
    proposalKind = proposalKind.strip();
    targetId = targetId == null || targetId.isBlank() ? null : targetId.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.PROPOSAL.getCode();
  }

  @Override
  public String objectKey() {
    return proposalId;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.PROPOSAL;
  }
}
