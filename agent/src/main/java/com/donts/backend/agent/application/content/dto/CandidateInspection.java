package com.donts.backend.agent.application.content.dto;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;

/**
 * 来自持久候选的实际内容，不能由模型自报替代。
 *
 * @param state      权威候选状态
 * @param candidate  持久候选结果
 * @param content    已验证的实际原生正文
 * @param proposalId 已绑定的正式提案身份
 */
public record CandidateInspection(
    String state, CandidateView candidate, DocumentContent content, String proposalId) {}
