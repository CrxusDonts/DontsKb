package com.donts.backend.knowledge.api.draft;

import java.util.Map;

/**
 * 可定位、脱敏且有界的草稿问题。
 */
@com.fasterxml.jackson.annotation.JsonInclude(
    com.fasterxml.jackson.annotation.JsonInclude.Include.ALWAYS)
public record DraftIssue(
    String code, String path, String message, Object actual, Map<String, Object> expected) {
  public DraftIssue {
    expected = Map.copyOf(expected);
  }
}
