package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * 统一防空转守卫；按 (taskId, goalRevision, toolName, targetKey, inputHash, failureCategory, diagnosticHash)
 * 追踪重复无效失败，在新证据、参数变化、版本变化或依赖恢复时自动重置，避免任务陷入无进展循环。
 */
@Component
public class LoopProgressGuard {
  /** 同签名连续失败达到该次数时触发无进展中止。 */
  public static final int MAX_IDENTICAL_FAILURES = 3;

  /** 按单次运行目标修订维护的失败计数器表。 */
  private final ConcurrentHashMap<RunKey, ConcurrentHashMap<FailureSignature, Integer>> runs =
      new ConcurrentHashMap<>();

  /**
   * 记录一次工具失败并判定是否已构成无进展重复循环。
   *
   * @param lease 当前运行租约
   * @param toolName 精确工具名
   * @param targetKey 目标对象键（如句柄、路径或文档标识），可为空
   * @param inputHash 规范化入参摘要
   * @param category 结构化失败分类
   * @param diagnostic 脱敏诊断文本，可为空
   * @return 达到或超过连续重复阈值时返回 true
   */
  public boolean recordFailure(
      RunLease lease,
      String toolName,
      String targetKey,
      String inputHash,
      ToolFailureCategory category,
      String diagnostic) {
    if (lease == null || toolName == null || toolName.isBlank() || category == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 1. 预算耗尽与权限拒绝属于立即不可恢复失败，直接按相同签名累加并交由上层收敛。
    RunKey runKey = new RunKey(lease.taskId(), lease.goalRevision());
    FailureSignature signature =
        new FailureSignature(
            toolName.strip(),
            normalizeTarget(targetKey),
            inputHash == null ? "" : inputHash.strip(),
            category,
            sha256(diagnostic == null ? "" : diagnostic.strip()));
    ConcurrentHashMap<FailureSignature, Integer> counters =
        runs.computeIfAbsent(runKey, ignored -> new ConcurrentHashMap<>());
    // 2. 原子递增连续相同失败签名计数，达到阈值时向调度器返回停止信号。
    int attempts = counters.merge(signature, 1, Integer::sum);
    return attempts >= MAX_IDENTICAL_FAILURES;
  }

  /**
   * 在工具成功执行、读取到新材料或依赖恢复后重置相关失败计数，允许基于新证据继续推进。
   *
   * @param lease 当前运行租约
   * @param toolName 成功执行的工具名
   * @param targetKey 成功操作的目标对象键，可为空
   */
  public void recordSuccess(RunLease lease, String toolName, String targetKey) {
    if (lease == null) {
      return;
    }
    RunKey runKey = new RunKey(lease.taskId(), lease.goalRevision());
    ConcurrentHashMap<FailureSignature, Integer> counters = runs.get(runKey);
    if (counters == null || counters.isEmpty()) {
      return;
    }
    // 任意一次有效工具成功都代表获得了新信息或状态推进，清空当前运行的旧空转计数。
    counters.clear();
  }

  /**
   * 当本轮收到新材料、目标版本变化或依赖恢复时显式清空该目标修订的失败记录。
   *
   * @param lease 当前运行租约
   */
  public void resetForNewEvidence(RunLease lease) {
    if (lease == null) {
      return;
    }
    RunKey runKey = new RunKey(lease.taskId(), lease.goalRevision());
    Map<FailureSignature, Integer> counters = runs.get(runKey);
    if (counters != null) {
      counters.clear();
    }
  }

  /**
   * 在运行收尾的 finally 块中清理内存状态，防止长驻进程泄漏。
   *
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   */
  public void clearRun(String taskId, long goalRevision) {
    if (taskId == null || taskId.isBlank()) {
      return;
    }
    runs.remove(new RunKey(taskId, goalRevision));
  }

  private static String normalizeTarget(String targetKey) {
    return targetKey == null || targetKey.isBlank() ? "-" : targetKey.strip();
  }

  private static String sha256(String value) {
    try {
      byte[] digest =
          MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  /**
   * 标识一次任务特定目标修订的隔离键。
   *
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   */
  private record RunKey(String taskId, long goalRevision) {}

  /**
   * 用于判定“同一动作、同一入参、同一根因重复失败”的稳定签名。
   *
   * @param toolName 精确工具名
   * @param targetKey 规范化目标对象键
   * @param inputHash 规范化输入摘要
   * @param category 结构化失败分类
   * @param diagnosticHash 脱敏诊断摘要
   */
  private record FailureSignature(
      String toolName,
      String targetKey,
      String inputHash,
      ToolFailureCategory category,
      String diagnosticHash) {}
}
