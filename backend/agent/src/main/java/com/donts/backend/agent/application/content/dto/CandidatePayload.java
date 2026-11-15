package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 冻结的实际正文和批准输入；正式批准不能重解释模型原始输入。
 *
 * @param content   已验证的实际原生正文
 * @param create    冻结的新建批准输入
 * @param edit      冻结的修改批准输入
 * @param artifacts 本候选明确引用的作品及版本
 */
public record CandidatePayload(
    DocumentContent content,
    CreateProposalContent create,
    EditProposalContent edit,
    List<DocumentArtifact> artifacts) {
  public CandidatePayload {
    artifacts = artifacts == null ? List.of() : List.copyOf(artifacts);
  }

  public CandidatePayload(
      DocumentContent content, CreateProposalContent create, EditProposalContent edit) {
    this(content, create, edit, List.of());
  }
}
