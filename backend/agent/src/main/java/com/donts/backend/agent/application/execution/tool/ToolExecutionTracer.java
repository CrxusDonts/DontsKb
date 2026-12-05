package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 工具调度执行轨迹投影与落库协作者；负责入参脱敏摘要、RUNNING 记录写入及各封闭终态投影（非 Spring Bean，由 {@link ToolDispatcher} 持有）。
 */
@RequiredArgsConstructor
final class ToolExecutionTracer {
  /**
   * 执行记录条目类型：工具调用。
   */
  private static final String ITEM_KIND_TOOL = "tool";

  /**
   * 执行轨迹的输入详情字符上限。
   */
  private static final int INPUT_DETAIL_LIMIT = 4096;

  /**
   * 执行轨迹的输出详情字符上限。
   */
  private static final int OUTPUT_DETAIL_LIMIT = 16384;

  /**
   * 结构化执行轨迹持久化端口。
   */
  private final ExecutionHistoryStore history;

  /**
   * 可信系统时钟。
   */
  private final Clock clock;

  /**
   * 构造脱敏输入摘要并持久化 RUNNING 状态执行轨迹，返回供终态更新复用的追踪会话。
   *
   * @param lease 当前运行可信租约
   * @param handler 目标工具处理器
   * @param callId 规范化后的调用标识
   * @param safeArgs 非空原始参数映射
   * @return 供终态更新使用的轨迹追踪会话
   */
  TraceSession begin(
      RunLease lease, ToolHandler<?, ?> handler, String callId, Map<String, Object> safeArgs) {
    Instant startedAt = clock.instant();
    String itemId = deterministicItemId(lease, callId);
    TraceInput historyInput = traceInput(handler, safeArgs);
    TextClip inputClip = clip(historyInput.text(), INPUT_DETAIL_LIMIT);
    AgentToolMetadata meta = AgentToolCatalog.resolve(handler.name());
    ExecutionItem item =
        ExecutionItem.builder()
            .id(itemId)
            .taskId(lease.taskId())
            .callId(callId)
            .kind(ITEM_KIND_TOOL)
            .name(handler.name())
            .status(ExecutionItemStatus.RUNNING.getCode())
            .preview(historyInput.preview())
            .outputPreview(null)
            .errorCode(null)
            .durationMillis(0L)
            .startedAt(startedAt)
            .finishedAt(null)
            .revision(1)
            .retryOf(null)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .workspacePath(historyInput.workspacePath())
            .exitCode(null)
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(item, inputClip.text(), "", inputClip.truncated(), false);
    history.toolExecution(lease, detail);
    return new TraceSession(itemId, callId, handler.name(), historyInput, startedAt);
  }

  /**
   * 按工具封闭执行结果计算耗时、状态码与脱敏输出摘要并持久化终态轨迹。
   *
   * @param lease 当前运行可信租约
   * @param session 开始阶段生成的轨迹追踪会话
   * @param outcome 工具执行封闭结果
   */
  void finish(RunLease lease, TraceSession session, ToolOutcome<?> outcome) {
    Instant finishedAt = clock.instant();
    long durationMillis =
        Math.max(0L, Duration.between(session.startedAt(), finishedAt).toMillis());
    String status;
    String errorCode = null;
    String rawOutput;
    if (outcome instanceof ToolOutcome.Succeeded<?> ok) {
      status = ExecutionItemStatus.COMPLETED.getCode();
      rawOutput =
          StringUtils.isNotBlank(ok.summary()) ? ok.summary() : JsonUtils.toJson(ok.value());
    } else if (outcome instanceof ToolOutcome.NeedsCorrection<?> correction) {
      status = ExecutionItemStatus.NEEDS_CORRECTION.getCode();
      errorCode = correction.code();
      rawOutput = JsonUtils.toJson(correction.diagnostic());
    } else if (outcome instanceof ToolOutcome.AwaitingDecision<?> pending) {
      status = ExecutionItemStatus.WAITING_CONFIRMATION.getCode();
      rawOutput = Objects.requireNonNullElse(pending.summary(), pending.proposalId());
    } else if (outcome instanceof ToolOutcome.OutcomeUnknown<?> unknown) {
      status = ExecutionItemStatus.UNKNOWN.getCode();
      errorCode = TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode();
      rawOutput = unknown.diagnostic();
    } else {
      ToolOutcome.Failed<?> failed = (ToolOutcome.Failed<?>) outcome;
      status =
          failed.category() == ToolFailureCategory.INVALID_ARGUMENTS && failed.retryable()
              ? ExecutionItemStatus.NEEDS_CORRECTION.getCode()
              : ExecutionItemStatus.FAILED.getCode();
      errorCode = failed.code();
      rawOutput = failed.diagnostic();
    }

    String historyOutput = TraceText.output(rawOutput);
    TextClip inputClip = clip(session.historyInput().text(), INPUT_DETAIL_LIMIT);
    TextClip outputClip = clip(historyOutput, OUTPUT_DETAIL_LIMIT);
    AgentToolMetadata meta = AgentToolCatalog.resolve(session.toolName());
    Integer exitCode = ToolTracePreview.extractExitCode(session.toolName(), historyOutput);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(session.itemId())
            .taskId(lease.taskId())
            .callId(session.callId())
            .kind(ITEM_KIND_TOOL)
            .name(session.toolName())
            .status(status)
            .preview(session.historyInput().preview())
            .outputPreview(ToolTracePreview.outputPreview(historyOutput))
            .errorCode(errorCode)
            .durationMillis(durationMillis)
            .startedAt(session.startedAt())
            .finishedAt(finishedAt)
            .revision(2)
            .retryOf(null)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .workspacePath(session.historyInput().workspacePath())
            .exitCode(exitCode)
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(
            item,
            inputClip.text(),
            outputClip.text(),
            inputClip.truncated(),
            outputClip.truncated());
    history.toolExecution(lease, detail);
  }

  private static TraceInput traceInput(ToolHandler<?, ?> handler, Map<String, Object> arguments) {
    Object cleaned = handler.traceArguments() ? TraceText.clean(arguments) : Map.of();
    return new TraceInput(
        TraceText.scrub(JsonUtils.toJson(cleaned)),
        ToolTracePreview.inputPreview(handler.name(), cleaned),
        ToolTracePreview.extractWorkspacePath(handler.name(), cleaned));
  }

  private static String deterministicItemId(RunLease lease, String callId) {
    String seed = lease.taskId() + ":" + lease.runId() + ":" + callId;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }

  private static TextClip clip(String value, int maxChars) {
    String safe = Objects.requireNonNullElse(value, "");
    if (safe.length() <= maxChars) {
      return new TextClip(safe, false);
    }
    int end = maxChars;
    if (end > 0 && Character.isHighSurrogate(safe.charAt(end - 1))) {
      end--;
    }
    return new TextClip(safe.substring(0, end), true);
  }

  /**
   * 单次工具调用在 RUNNING 到终态之间共享的轨迹上下文。
   *
   * @param itemId 确定性执行记录条目 ID
   * @param callId 规范化工具调用 ID
   * @param toolName 精确工具名
   * @param historyInput 脱敏后的入参详情与摘要
   * @param startedAt 工具调用开始时刻
   */
  record TraceSession(
      String itemId, String callId, String toolName, TraceInput historyInput, Instant startedAt) {}

  /**
   * 脱敏后的工具入参详情与摘要。
   *
   * @param text 脱敏后的执行详情输入
   * @param preview 时间线上的简短摘要
   * @param workspacePath 规范化的沙箱工作区相对路径，非文件类工具可空
   */
  private record TraceInput(String text, String preview, String workspacePath) {}

  /**
   * 截断后的文本与截断标记。
   *
   * @param text 截断后的安全文本
   * @param truncated 是否发生截断
   */
  private record TextClip(String text, boolean truncated) {}
}
