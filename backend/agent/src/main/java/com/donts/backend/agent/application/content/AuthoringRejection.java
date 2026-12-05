package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 文档编译、媒资解析或块校验阶段的结构化拒绝异常。 */
final class AuthoringRejection extends RuntimeException {
  /** 错误码：参数无效。 */
  static final String CODE_INVALID_ARGUMENT = "invalid_argument";

  /** 错误码：资产引用无效或无权访问。 */
  static final String CODE_INVALID_ASSET = "invalid_asset_reference";

  /** 错误码：未配置 E2B 渲染环境。 */
  static final String CODE_E2B_NOT_CONFIGURED = "e2b_not_configured";

  /** 错误码：依赖服务不可用。 */
  static final String CODE_DEPENDENCY_UNAVAILABLE = "dependency_unavailable";

  /** 错误码：载荷超过大小上限。 */
  static final String CODE_PAYLOAD_TOO_LARGE = "payload_too_large";

  /** 机器可读拒绝码。 */
  private final String code;

  /** 修订冲突时最新的文档修订号。 */
  private final Long currentRevision;

  /** 结构化错误诊断详情。 */
  private final Map<String, Object> details;

  /** 拒绝前已累计的非阻断告警列表。 */
  private final List<String> warnings;

  AuthoringRejection(
      String code,
      String message,
      Long currentRevision,
      Map<String, Object> details,
      List<String> warnings) {
    super(message);
    this.code = code;
    this.currentRevision = currentRevision;
    this.details = details == null ? Map.of() : Map.copyOf(details);
    this.warnings = warnings == null ? List.of() : List.copyOf(warnings);
  }

  static AuthoringRejection of(String code, String message) {
    return new AuthoringRejection(code, message, null, Map.of(), List.of());
  }

  static AuthoringRejection fromArtifactIssue(ArtifactSourceException exception) {
    DraftIssue issue = exception.getIssue();
    Map<String, Object> info = extractIssueDetails(issue);
    return new AuthoringRejection(issue.code(), issue.message(), null, info, List.of());
  }

  static Map<String, Object> extractIssueDetails(DraftIssue issue) {
    Map<String, Object> info = new LinkedHashMap<>();
    if (issue.path() != null && !issue.path().isBlank()) {
      info.put("path", issue.path());
    }
    if (issue.actual() instanceof Map<?, ?> actualMap) {
      actualMap.forEach((k, v) -> info.put(String.valueOf(k), v));
    } else if (issue.actual() != null) {
      info.put("actual", issue.actual());
    }
    if (issue.expected() != null && !issue.expected().isEmpty()) {
      info.putAll(issue.expected());
    }
    return info;
  }

  String code() {
    return code;
  }

  Long currentRevision() {
    return currentRevision;
  }

  Map<String, Object> details() {
    return details;
  }

  List<String> warnings() {
    return warnings;
  }
}
