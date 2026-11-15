package com.donts.backend.agent.application.codeartifact.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * @param items      本人已发布版本
 * @param nextCursor 之后继续的稳定游标，无更多为null
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactPage(List<CodeArtifactSummary> items, String nextCursor) {
  public CodeArtifactPage {
    items = List.copyOf(items);
  }
}
