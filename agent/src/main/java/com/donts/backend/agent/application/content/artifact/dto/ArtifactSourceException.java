package com.donts.backend.agent.application.content.artifact.dto;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import lombok.Getter;

/**
 * 可修正作品错误，仅携带安全诊断，不携带解析器栈或原始stderr。
 */
@Getter
public final class ArtifactSourceException extends RuntimeException {
  /**
   * 可回传模型的服务端诊断。
   */
  private final DraftIssue issue;

  public ArtifactSourceException(DraftIssue issue) {
    super(issue.code());
    this.issue = issue;
  }
}
