package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * 同callId返回模型的诊断或可批准候选身份，绝不代表文章已保存。
 *
 * @param status                  工具结果稳定编码
 * @param candidateId             现有候选身份，首次缺省
 * @param candidateVersion        本次结果绑定的版本
 * @param baseRevision            已读取的正文修订
 * @param digest                  就绪候选摘要，错误时为空
 * @param issues                  可定位且有界的诊断
 * @param warnings                格式转换限制与告警
 * @param repairAttemptsRemaining 本候选尚可自动修正次数
 * @param documentChanged         准备阶段固定为false
 * @param approvalCreated         准备阶段固定为false
 * @param segment 本段编辑及剩余工作；单次编辑为空
 */
@Builder(toBuilder = true)
public record CandidateView(
    String status,
    String candidateId,
    int candidateVersion,
    long baseRevision,
    String digest,
    List<DraftIssue> issues,
    List<MarkdownWarning> warnings,
    int repairAttemptsRemaining,
    boolean documentChanged,
    boolean approvalCreated,
    @JsonInclude(JsonInclude.Include.NON_NULL) EditSegment segment) {
  public CandidateView {
    issues = List.copyOf(issues);
    warnings = List.copyOf(warnings);
  }
}
