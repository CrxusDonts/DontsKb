package com.donts.backend.publishing.interfaces.http.dto;

/**
 * 预览当前站点。
 *
 * @param baseRevision 当前站点修订
 */
public record RevisionInput(Long baseRevision) {
  public RevisionInput {
    PublishingInputRules.revision(baseRevision, false);
  }
}
