package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;

/**
 * 审批发布前已准备的不可变内容。
 *
 * @param candidate 候选身份和版本
 * @param expiredProposalId 本次替代的已过期提案，可空
 * @param body 已准备的提案正文描述
 */
public record PreparedWorkflowReview(
    CandidateView candidate, String expiredProposalId, PreparedProposalBody body) {}
