package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;

/**
 * 负责将 L2 自动上下文压缩的实时生命周期事件（running → completed/failed/interrupted）与交接摘要写入结构化执行时间线，并在非致命存储异常时降级记录告警。
 */
@Slf4j
@RequiredArgsConstructor
final class ContextCompactionHistoryRecorder {
  /**
   * 压缩预览文本最大字符数。
   */
  private static final int MAX_PREVIEW_CHARS = 500;

  /**
   * 压缩摘要输出预览最大字符数。
   */
  private static final int MAX_OUTPUT_PREVIEW_CHARS = 200;

  /**
   * 压缩元数据中触发原因的固定键名。
   */
  private static final String KEY_REASON = "reason";

  /**
   * 结构化执行轨迹持久化端口。
   */
  private final ExecutionHistoryStore history;

  /**
   * 当前运行可信租约。
   */
  private final RunLease lease;

  /**
   * 在摘要模型调用开始前写入 {@code running} 态执行项并更新任务当前阶段说明，返回供终态更新复用的会话句柄。
   *
   * @param startedAt 压缩起始时刻
   * @param reason 触发原因编码
   * @return 本次进行中的上下文压缩轨迹句柄
   */
  ActiveCompaction start(Instant startedAt, String reason) {
    String itemId = UUID.randomUUID().toString();
    String callId = "compaction-" + UUID.randomUUID();
    ActiveCompaction active = new ActiveCompaction(itemId, callId, startedAt, reason);
    if (history == null || lease == null) {
      return active;
    }
    String preview = withReasonSuffix("正在整理较早上下文…", reason);
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put(KEY_REASON, reason);
    AgentToolMetadata meta = AgentToolCatalog.resolve(ContextCompactionMiddleware.ITEM_NAME);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(active.itemId())
            .taskId(lease.taskId())
            .callId(active.callId())
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name(ContextCompactionMiddleware.ITEM_NAME)
            .status(ExecutionItemStatus.RUNNING.getCode())
            .preview(TraceText.limit(preview, MAX_PREVIEW_CHARS))
            .outputPreview("")
            .durationMillis(0L)
            .startedAt(active.startedAt())
            .finishedAt(null)
            .revision(1)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(item, JsonUtils.toJson(metadata), "", false, false);
    updateProgress(ContextCompactionMiddleware.ITEM_NAME, false);
    writeToolExecution(detail, false);
    return active;
  }

  /**
   * 将进行中的 L2 上下文压缩条目推进为 {@code completed} 终态（revision = 2），写入释放 Token 估算与完整脱敏摘要，并清空阶段说明。
   *
   * @param active 开始阶段生成的压缩轨迹句柄
   * @param beforeTokens 压缩前估算 Token 数
   * @param afterTokens 压缩后估算 Token 数
   * @param compactedUnits 被压缩的前缀原子单元数
   * @param summaryText 生成的交接摘要正文
   */
  void complete(
      ActiveCompaction active,
      int beforeTokens,
      int afterTokens,
      int compactedUnits,
      String summaryText) {
    if (history == null || lease == null || active == null) {
      return;
    }
    Instant finishedAt = Instant.now();
    long durationMillis = Math.max(0L, Duration.between(active.startedAt(), finishedAt).toMillis());
    int savedTokens = Math.max(0, beforeTokens - afterTokens);
    String preview =
        withReasonSuffix(
            "释放约 "
                + ContextCompactionTranscriptRenderer.formatTokenCount(savedTokens)
                + " tokens · 压缩 "
                + compactedUnits
                + " 轮",
            active.reason());
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put(KEY_REASON, active.reason());
    metadata.put("beforeTokens", beforeTokens);
    metadata.put("afterTokens", afterTokens);
    metadata.put("savedTokens", savedTokens);
    metadata.put("compactedUnits", compactedUnits);
    String safeSummary = TraceText.scrub(summaryText);
    AgentToolMetadata meta = AgentToolCatalog.resolve(ContextCompactionMiddleware.ITEM_NAME);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(active.itemId())
            .taskId(lease.taskId())
            .callId(active.callId())
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name(ContextCompactionMiddleware.ITEM_NAME)
            .status(ExecutionItemStatus.COMPLETED.getCode())
            .preview(TraceText.limit(preview, MAX_PREVIEW_CHARS))
            .outputPreview(TraceText.limit(safeSummary, MAX_OUTPUT_PREVIEW_CHARS))
            .durationMillis(durationMillis)
            .startedAt(active.startedAt())
            .finishedAt(finishedAt)
            .revision(2)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(
            item,
            JsonUtils.toJson(metadata),
            safeSummary,
            false,
            summaryText.length() >= ContextCompactionSummarizer.MAX_SUMMARY_CHARS);
    writeToolExecution(detail, false);
    updateProgress(null, false);
  }

  /**
   * 压缩异常失败时以尽最大努力方式将条目推进为 {@code failed} 终态并清空阶段说明，绝不遮蔽原始异常。
   *
   * @param active 开始阶段生成的压缩轨迹句柄
   * @param reasonNote 面向用户展示的失败说明
   */
  void fail(ActiveCompaction active, String reasonNote) {
    finishUnsuccessfully(active, ExecutionItemStatus.FAILED, reasonNote);
  }

  /**
   * 压缩被取消或中断时以尽最大努力方式将条目推进为 {@code interrupted} 终态并清空阶段说明，绝不遮蔽原始取消信号。
   *
   * @param active 开始阶段生成的压缩轨迹句柄
   * @param reasonNote 面向用户展示的中断说明
   */
  void cancel(ActiveCompaction active, String reasonNote) {
    finishUnsuccessfully(active, ExecutionItemStatus.INTERRUPTED, reasonNote);
  }

  /**
   * 判断错误码是否属于不可降级的致命运行控制异常（租约失效、登录失活或预算耗尽）。
   *
   * @param code 业务错误码
   * @return 需要立即中断推理并返回给外层的致命控制错误返回 {@code true}
   */
  static boolean isFatalControlError(ErrorCode code) {
    return code == ErrorCode.AGENT_LEASE_LOST
        || code == ErrorCode.UNAUTHENTICATED
        || code == ErrorCode.AGENT_BUDGET_EXHAUSTED;
  }

  private void finishUnsuccessfully(
      ActiveCompaction active, ExecutionItemStatus terminalStatus, String reasonNote) {
    if (history == null || lease == null || active == null) {
      return;
    }
    Instant finishedAt = Instant.now();
    long durationMillis = Math.max(0L, Duration.between(active.startedAt(), finishedAt).toMillis());
    String fallbackNote =
        terminalStatus == ExecutionItemStatus.INTERRUPTED
            ? withReasonSuffix("上下文压缩已取消", active.reason())
            : withReasonSuffix("上下文压缩失败", active.reason());
    String resolvedNote = StringUtils.isBlank(reasonNote) ? fallbackNote : reasonNote;
    String safePreview = TraceText.limit(TraceText.scrub(resolvedNote), MAX_PREVIEW_CHARS);
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put(KEY_REASON, active.reason());
    AgentToolMetadata meta = AgentToolCatalog.resolve(ContextCompactionMiddleware.ITEM_NAME);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(active.itemId())
            .taskId(lease.taskId())
            .callId(active.callId())
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name(ContextCompactionMiddleware.ITEM_NAME)
            .status(terminalStatus.getCode())
            .preview(safePreview)
            .outputPreview("")
            .durationMillis(durationMillis)
            .startedAt(active.startedAt())
            .finishedAt(finishedAt)
            .revision(2)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(item, JsonUtils.toJson(metadata), "", false, false);
    writeToolExecution(detail, true);
    updateProgress(null, true);
  }

  private void updateProgress(String action, boolean bestEffort) {
    try {
      history.progress(lease, action);
    } catch (BusinessException lost) {
      if (!bestEffort && isFatalControlError(lost.getCode())) {
        throw lost;
      }
      log.warn(
          "Agent 上下文压缩阶段状态更新失败：taskId={}, errorCode={}", lease.taskId(), lost.getCode().getCode());
    } catch (RuntimeException error) {
      log.warn(
          "Agent 上下文压缩阶段状态更新异常：taskId={}, cause={}",
          lease.taskId(),
          error.getClass().getSimpleName());
    }
  }

  private void writeToolExecution(ExecutionItemDetail detail, boolean bestEffort) {
    try {
      history.toolExecution(lease, detail);
    } catch (BusinessException lost) {
      if (!bestEffort && isFatalControlError(lost.getCode())) {
        throw lost;
      }
      log.warn(
          "Agent 上下文压缩执行项记录失败：taskId={}, errorCode={}", lease.taskId(), lost.getCode().getCode());
    } catch (RuntimeException error) {
      log.warn(
          "Agent 上下文压缩执行项记录异常：taskId={}, cause={}",
          lease.taskId(),
          error.getClass().getSimpleName());
    }
  }

  private static String withReasonSuffix(String prefix, String reason) {
    return prefix + "（" + reasonLabel(reason) + "）";
  }

  private static String reasonLabel(String reason) {
    return ContextCompactionMiddleware.REASON_OVERFLOW_RECOVERY.equals(reason) ? "超窗兜底" : "阈值触发";
  }

  /**
   * 单次进行中的 L2 上下文自动压缩轨迹会话句柄。
   *
   * @param itemId 本次压缩执行记录条目 ID
   * @param callId 本次压缩关联的调用标识
   * @param startedAt 压缩起始时刻
   * @param reason 触发原因编码
   */
  record ActiveCompaction(String itemId, String callId, Instant startedAt, String reason) {}
}
