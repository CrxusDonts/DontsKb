package com.donts.backend.agent.infrastructure.sandbox.shared;

import java.time.*;
import java.util.Objects;
import lombok.Builder;

/**
 * @param ownerId 可信账号归属
 * @param credentialVersion 原供应商不可变版本
 * @param operationId     原创建操作身份
 * @param templateId      已冻结环境
 * @param deadline        绝对执行期限
 * @param mayCreate       是否首次派发；恢复禁止创建
 * @param serializedState 仅内存中的SDK连接状态，诊断不输出
 * @param readTimeout     单次读取上限
 * @param callTimeout     单次调用上限
 * @param allowInternet   是否允许沙箱访问公网；默认false禁网
 */
@Builder(toBuilder = true)
public record SandboxSessionSpec(
    String ownerId,
    String credentialVersion,
    String operationId,
    String templateId,
    Instant deadline,
    boolean mayCreate,
    String serializedState,
    Duration readTimeout,
    Duration callTimeout,
    boolean allowInternet) {
  /** 允许的单次沙箱 HTTP 调用最大超时，需覆盖单次 180 秒受控命令及传输余量。 */
  public static final Duration MAX_CALL_TIMEOUT = Duration.ofSeconds(210);

  public SandboxSessionSpec {
    Objects.requireNonNull(deadline);
    Objects.requireNonNull(ownerId);
    Objects.requireNonNull(credentialVersion);
    if (operationId == null || !operationId.matches("[a-zA-Z0-9_-]{1,100}")) {
      throw new IllegalArgumentException("Invalid sandbox operation");
    }
    readTimeout = readTimeout == null ? Duration.ofSeconds(65) : readTimeout;
    callTimeout = callTimeout == null ? Duration.ofSeconds(70) : callTimeout;
    if (readTimeout.isNegative()
        || readTimeout.isZero()
        || callTimeout.compareTo(readTimeout) < 0
        || callTimeout.compareTo(MAX_CALL_TIMEOUT) > 0) {
      throw new IllegalArgumentException("Invalid sandbox transport limits");
    }
  }

  @Override
  public String toString() {
    return "SandboxSessionSpec[operationId=" + operationId + ", deadline=" + deadline + "]";
  }

  /**
   * Builder同样只输出安全标记，不能打印SDK连接令牌。
   */
  public static class SandboxSessionSpecBuilder {
    @Override
    public String toString() {
      return "SandboxSessionSpecBuilder[redacted]";
    }
  }
}
