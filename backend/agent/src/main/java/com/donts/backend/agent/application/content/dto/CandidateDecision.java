package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;

/**
 * 正式提案或可信系统校验拒绝，二者不混为用户决定。
 *
 * @param proposal   已生成的正式提案，校验失败时为空
 * @param diagnostic 系统校验拒绝，成功时为空
 */
public record CandidateDecision(ProposalSummary proposal, CandidateView diagnostic) {}
