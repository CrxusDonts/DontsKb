package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 冻结的正文编辑提案内容。
 *
 * @param plan     用户将批准的原生正文变更计划
 * @param prepared 预览时冻结的原文、候选正文及变化说明
 * @param segment 本段编辑及剩余工作；单次编辑为空
 */
public record EditProposalContent(
    ContentEditPlan plan,
    PreparedEdit prepared,
    @JsonInclude(JsonInclude.Include.NON_NULL) EditSegment segment) {
  public EditProposalContent(ContentEditPlan plan, PreparedEdit prepared) {
    this(plan, prepared, null);
  }
}
