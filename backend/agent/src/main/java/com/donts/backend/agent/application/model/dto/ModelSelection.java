package com.donts.backend.agent.application.model.dto;

/**
 * 会话确认的个人模型版本。
 * @param catalogRevision catalogRevision 的值
 * @param expectedModelVersion expectedModelVersion 的值
 * @param expectedRevision expectedRevision 的值
 * @param profileId profileId 的值
 * @param source source 的值
 */
public record ModelSelection(
    String source,
    String profileId,
    String expectedModelVersion,
    Long expectedRevision,
    long catalogRevision) {
  public ModelSelection {
    boolean personal = "personal".equals(source);
    if (!personal
        || expectedModelVersion == null
        || expectedModelVersion.isBlank()
        || catalogRevision < 0
        || (profileId == null
            || profileId.isBlank()
            || expectedRevision == null
            || expectedRevision < 1)) {
      throw new IllegalArgumentException("Invalid model selection");
    }
  }
}
