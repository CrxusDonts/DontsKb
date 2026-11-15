package com.donts.backend.knowledge.api.draft;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.Map;

/**
 * 可定位、脱敏且有界的草稿问题。
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record DraftIssue(
    String code, String path, String message, Object actual, Map<String, Object> expected) {
  public DraftIssue {
    expected = Map.copyOf(expected);
  }

  /**
   * 按标准诊断编码枚举创建不带附加预期约束的草稿问题。
   *
   * @param code 诊断编码
   * @param path 问题定位路径
   * @param message 中文问题说明
   * @return 草稿问题实例
   */
  public static DraftIssue of(DraftIssueCode code, String path, String message) {
    return new DraftIssue(code.getCode(), path, message, null, Map.of());
  }

  /**
   * 按标准诊断编码枚举创建带实际值或预期约束的草稿问题。
   *
   * @param code 诊断编码
   * @param path 问题定位路径
   * @param message 中文问题说明
   * @param actual 脱敏后的实际值
   * @param expected 预期取值或范围约束
   * @return 草稿问题实例
   */
  public static DraftIssue of(
      DraftIssueCode code,
      String path,
      String message,
      Object actual,
      Map<String, Object> expected) {
    return new DraftIssue(code.getCode(), path, message, actual, expected);
  }
}
