package com.donts.backend.agent.infrastructure.content.render;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.security.SecretRedactor;
import io.agentscope.harness.agent.sandbox.SandboxException;
import java.io.InterruptedIOException;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * 远端渲染失败的脱敏结构化诊断摘要与异常分类器，绝不携带原始图源或明文凭据。
 *
 * @param failureType 捕获到的异常类型简称
 * @param failureCode 沙箱、作品或业务稳定失败码（如有）
 * @param exitCode 远端命令非零退出码（如有）
 * @param detail 脱敏且截断至安全上限的单行摘要
 */
record RenderFailureDiagnostics(
    String failureType, String failureCode, Integer exitCode, String detail) {
  /** 诊断日志单条脱敏摘要最大字符数。 */
  static final int MAX_LOG_EXCERPT_CHARS = 400;

  /** 遍历异常因果链的最大深度。 */
  private static final int MAX_CAUSE_DEPTH = 32;

  /** 脱敏诊断文本中匹配远端 HTTP/HTTPS 地址的模式。 */
  private static final Pattern URL_PATTERN = Pattern.compile("(?i)https?://\\S+");

  /** 诊断摘要字段前缀：标准错误输出。 */
  private static final String PREFIX_STDERR = "stderr=";

  /** 诊断摘要字段前缀：标准输出。 */
  private static final String PREFIX_STDOUT = "stdout=";

  /** 诊断摘要空值占位。 */
  private static final String NONE_VALUE = "none";

  /**
   * 判断异常是否属于用户源码语法或内容校验失败（非环境故障），此类失败不应回落临时沙箱重试。
   *
   * @param failure 渲染失败异常
   * @return 属于用户源码/内容错误时返回 {@code true}
   */
  static boolean isSourceFailure(Throwable failure) {
    if (!(failure instanceof ArtifactSourceException sourceException)) {
      return false;
    }
    return ArtifactIssueCode.findByCode(sourceException.getIssue().code())
        .map(code -> !code.isEnvironment())
        .orElse(true);
  }

  /**
   * 判断异常链中是否包含命令执行或 I/O 超时信号。
   *
   * @param failure 渲染失败异常
   * @return 命中超时异常时返回 {@code true}
   */
  static boolean isTimeoutFailure(Throwable failure) {
    Throwable current = failure;
    for (int depth = 0; current != null && depth < MAX_CAUSE_DEPTH; depth++) {
      if (current instanceof SandboxException.ExecTimeoutException
          || current instanceof InterruptedIOException) {
        return true;
      }
      Throwable next = current.getCause();
      if (next == current) {
        break;
      }
      current = next;
    }
    return false;
  }

  /**
   * 从渲染失败异常链中提取脱敏、有界的结构化诊断摘要。
   *
   * @param failure 渲染失败异常
   * @return 脱敏后的诊断摘要
   */
  static RenderFailureDiagnostics from(Throwable failure) {
    if (failure == null) {
      return new RenderFailureDiagnostics(NONE_VALUE, null, null, NONE_VALUE);
    }
    String failureType = failure.getClass().getSimpleName();
    String failureCode = extractFailureCode(failure);
    SandboxException.ExecException exec = findCause(failure, SandboxException.ExecException.class);
    if (exec != null) {
      String detail = formatExecDetail(exec.getStderr(), exec.getStdout());
      return new RenderFailureDiagnostics(failureType, failureCode, exec.getExitCode(), detail);
    }
    if (failure instanceof ArtifactSourceException sourceException) {
      String detail = formatSafeActual(sourceException.getIssue().actual());
      return new RenderFailureDiagnostics(failureType, failureCode, null, detail);
    }
    Throwable root = rootCause(failure);
    String detail =
        root instanceof SandboxFailure || root instanceof BusinessException
            ? NONE_VALUE
            : sanitizeText(root.getMessage());
    return new RenderFailureDiagnostics(failureType, failureCode, null, detail);
  }

  private static String extractFailureCode(Throwable failure) {
    if (failure instanceof SandboxFailure sandboxFailure) {
      return sandboxFailure.getCode();
    }
    if (failure instanceof ArtifactSourceException sourceException) {
      return sourceException.getIssue().code();
    }
    if (failure instanceof BusinessException business) {
      return business.getCode().getCode();
    }
    if (failure instanceof SandboxException sandboxException
        && sandboxException.getErrorCode() != null) {
      return sandboxException.getErrorCode().name();
    }
    SandboxFailure cause = findCause(failure, SandboxFailure.class);
    return cause == null ? null : cause.getCode();
  }

  private static <T extends Throwable> T findCause(Throwable error, Class<T> type) {
    Throwable current = error;
    for (int depth = 0; current != null && depth < MAX_CAUSE_DEPTH; depth++) {
      if (type.isInstance(current)) {
        return type.cast(current);
      }
      Throwable next = current.getCause();
      if (next == current) {
        break;
      }
      current = next;
    }
    return null;
  }

  private static Throwable rootCause(Throwable error) {
    Throwable current = error;
    for (int depth = 0; current.getCause() != null && depth < MAX_CAUSE_DEPTH; depth++) {
      Throwable next = current.getCause();
      if (next == current) {
        break;
      }
      current = next;
    }
    return current;
  }

  private static String formatExecDetail(String stderr, String stdout) {
    String safeErr = sanitizeText(stderr);
    String safeOut = sanitizeText(stdout);
    boolean hasErr = !NONE_VALUE.equals(safeErr);
    boolean hasOut = !NONE_VALUE.equals(safeOut);
    if (!hasErr && !hasOut) {
      return NONE_VALUE;
    }
    String combined =
        hasErr && hasOut
            ? PREFIX_STDERR + safeErr + " " + PREFIX_STDOUT + safeOut
            : (hasErr ? PREFIX_STDERR + safeErr : PREFIX_STDOUT + safeOut);
    return capLength(combined, MAX_LOG_EXCERPT_CHARS);
  }

  private static String formatSafeActual(Object actual) {
    if (!(actual instanceof Map<?, ?> map) || map.isEmpty()) {
      return NONE_VALUE;
    }
    TreeMap<String, String> sorted = new TreeMap<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      sorted.put(String.valueOf(entry.getKey()), String.valueOf(entry.getValue()));
    }
    StringBuilder builder = new StringBuilder();
    for (Map.Entry<String, String> entry : sorted.entrySet()) {
      if (builder.length() > 0) {
        builder.append(", ");
      }
      builder.append(entry.getKey()).append('=').append(entry.getValue());
    }
    return sanitizeText(builder.toString());
  }

  private static String sanitizeText(String raw) {
    if (raw == null || raw.isBlank()) {
      return NONE_VALUE;
    }
    String collapsed = raw.replace('\r', ' ').replace('\n', ' ').replaceAll("\\s+", " ").strip();
    String scrubbed = SecretRedactor.redact(collapsed);
    String redacted = URL_PATTERN.matcher(scrubbed).replaceAll(SecretRedactor.REDACTED);
    return capLength(redacted, MAX_LOG_EXCERPT_CHARS);
  }

  private static String capLength(String value, int maxChars) {
    if (value.length() <= maxChars) {
      return value;
    }
    int end = maxChars;
    if (Character.isHighSurrogate(value.charAt(end - 1))) {
      end--;
    }
    return value.substring(0, end);
  }
}
