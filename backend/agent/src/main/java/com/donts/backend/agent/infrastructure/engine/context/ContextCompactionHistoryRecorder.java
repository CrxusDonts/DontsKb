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

/**
 * 负责将 L2 自动上下文压缩事件与交接摘要写入结构化执行时间线，并在非致命存储异常时降级记录告警。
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
   * 结构化执行轨迹持久化端口。
   */
  private final ExecutionHistoryStore history;

  /**
   * 当前运行可信租约。
   */
  private final RunLease lease;

  /**
   * 持久化一次 L2 自动上下文压缩时间线条目，含释放 Token 估算与完整脱敏摘要正文。
   *
   * @param startedAt 压缩起始时刻
   * @param beforeTokens 压缩前估算 Token 数
   * @param afterTokens 压缩后估算 Token 数
   * @param compactedUnits 被压缩的前缀原子单元数
   * @param reason 触发原因编码
   * @param summaryText 生成的交接摘要正文
   */
  void record(
      Instant startedAt,
      int beforeTokens,
      int afterTokens,
      int compactedUnits,
      String reason,
      String summaryText) {
    if (history == null || lease == null) {
      return;
    }
    Instant finishedAt = Instant.now();
    long durationMillis = Math.max(0L, Duration.between(startedAt, finishedAt).toMillis());
    int savedTokens = Math.max(0, beforeTokens - afterTokens);
    String reasonLabel =
        ContextCompactionMiddleware.REASON_OVERFLOW_RECOVERY.equals(reason) ? "超窗兜底" : "阈值触发";
    String preview =
        "释放约 "
            + ContextCompactionTranscriptRenderer.formatTokenCount(savedTokens)
            + " tokens · 压缩 "
            + compactedUnits
            + " 轮（"
            + reasonLabel
            + "）";
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("reason", reason);
    metadata.put("beforeTokens", beforeTokens);
    metadata.put("afterTokens", afterTokens);
    metadata.put("savedTokens", savedTokens);
    metadata.put("compactedUnits", compactedUnits);
    String safeSummary = TraceText.scrub(summaryText);
    AgentToolMetadata meta = AgentToolCatalog.resolve(ContextCompactionMiddleware.ITEM_NAME);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(UUID.randomUUID().toString())
            .taskId(lease.taskId())
            .callId("compaction-" + UUID.randomUUID())
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name(ContextCompactionMiddleware.ITEM_NAME)
            .status(ExecutionItemStatus.COMPLETED.getCode())
            .preview(TraceText.limit(preview, MAX_PREVIEW_CHARS))
            .outputPreview(TraceText.limit(safeSummary, MAX_OUTPUT_PREVIEW_CHARS))
            .durationMillis(durationMillis)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .revision(1)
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
    try {
      history.toolExecution(lease, detail);
    } catch (BusinessException lost) {
      if (isFatalControlError(lost.getCode())) {
        throw lost;
      }
      log.warn(
          "Agent 上下文压缩执行项记录失败：taskId={}, errorCode={}", lease.taskId(), lost.getCode().getCode());
    }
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
}
