package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DelegatedStepKind;
import com.donts.backend.agent.domain.task.model.DelegatedStepStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry.ActiveRunHandle;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.validation.UuidValidator;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 为派生子 Agent 的只读工具套上父任务预算计量、单步工具调用轨迹持久化及材料引用提取包装。
 */
@RequiredArgsConstructor
final class DelegatedMeteredToolWrapper {
  /**
   * 子任务工具入参快照字符上限。
   */
  private static final int MAX_STEP_INPUT_CHARS = 4096;

  /**
   * 子任务工具输出预览字符上限。
   */
  private static final int MAX_STEP_OUTPUT_CHARS = 1200;

  /**
   * 子任务轨迹落库端口。
   */
  private final DelegatedTaskStore tasks;

  /**
   * 父任务的工具调用总预算端口。
   */
  private final TaskBudgetStore budgets;

  /**
   * 确保子任务仍归属当前活跃父运行租约。
   */
  private final TaskFence fence;

  /**
   * 隔离 PostgreSQL 与工具阻塞 I/O 的有界调度器。
   */
  private final Scheduler agentBlockingScheduler;

  /**
   * 包装单个只读工具，注入活跃检查、父预算扣减及起止轨迹落库。
   *
   * @param invocation 父调用上下文
   * @param childId 派生子任务 UUID
   * @param handle 进程内取消句柄
   * @param tracker 本次子流状态追踪器
   * @param source 原始只读工具
   * @return 带计量与轨迹记录的工具包装实例
   */
  AgentTool wrap(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      AgentTool source) {
    String toolName = source.getName();
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(toolName)
            .description(source.getDescription())
            .readOnly(true)
            .inputSchema(source.getParameters());
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.defer(
                () -> executeMeteredTool(invocation, childId, handle, tracker, source, param))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  /**
   * 从 {@code read_ref}/{@code read_doc} 的 JSON 输出中提取关联材料 UUID，无效或非目标工具返回 {@code null}。
   *
   * @param toolName 工具名称
   * @param rawOutput 原始工具文本输出
   * @return 标准 36 位材料 UUID 或空
   */
  static String extractMaterialId(String toolName, String rawOutput) {
    if (StringUtils.isBlank(rawOutput)) {
      return null;
    }
    if (!AgentToolNames.READ_REF.equals(toolName) && !AgentToolNames.READ_DOC.equals(toolName)) {
      return null;
    }
    try {
      Object parsed = JsonUtils.fromJson(rawOutput, Object.class);
      if (!(parsed instanceof Map<?, ?> map)) {
        return null;
      }
      Object candidate = null;
      if (map.get("material") instanceof Map<?, ?> material) {
        candidate = material.get("id");
      } else if (map.get("data") instanceof Map<?, ?> data
          && data.get("ref") instanceof Map<?, ?> ref) {
        candidate = ref.get("materialId");
      } else if (map.get("ref") instanceof Map<?, ?> ref) {
        candidate = ref.get("materialId");
      }
      if (candidate instanceof String id && UuidValidator.isCanonical(id)) {
        return id;
      }
    } catch (RuntimeException ignored) {
      return null;
    }
    return null;
  }

  private Mono<ToolResultBlock> executeMeteredTool(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      AgentTool source,
      ToolCallParam param) {
    String toolName = source.getName();
    RunLease lease = invocation.lease();
    DelegatedAssignmentCodec.ensureActive(fence, invocation);
    if (handle.isCancelled()) {
      return Mono.error(
          new CancellationException(DelegatedReadOnlyToolset.CANCELLED_BY_USER_REASON));
    }
    Map<String, Object> safeInput = Objects.requireNonNullElse(param.getInput(), Map.of());
    String toolCallId =
        param.getToolUseBlock() == null
            ? UUID.randomUUID().toString()
            : param.getToolUseBlock().getId();
    String childCall = childId + ":" + toolCallId;
    String hash = ContentDigests.sha256(JsonUtils.toCanonicalJson(safeInput));
    String title = resolveToolTitle(toolName);
    Object cleanedInput = TraceText.clean(safeInput);
    String inputJson =
        TraceText.limit(TraceText.scrub(JsonUtils.toJson(cleanedInput)), MAX_STEP_INPUT_CHARS);
    String inputPreview = ToolTracePreview.inputPreview(toolName, cleanedInput);
    String activity =
        inputPreview.isEmpty() ? title : TraceText.limit(title + "：" + inputPreview, 200);
    DelegatedTaskStepView step =
        safeRecordStepStart(
            lease,
            childId,
            DelegatedStepKind.TOOL_CALL.getCode(),
            title,
            inputPreview.isEmpty() ? null : inputPreview,
            inputJson,
            activity);
    long startedNanos = System.nanoTime();
    try {
      budgets.reserveTool(lease, toolName, childCall, hash, false, false);
    } catch (BusinessException failure) {
      long durationMs = DelegatedAssignmentCodec.elapsedMillis(startedNanos);
      if (failure.getCode() == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
        tracker.markBudgetExhausted();
      }
      if (step != null) {
        safeFinishStep(
            lease,
            childId,
            step.id(),
            DelegatedStepStatus.FAILED.getCode(),
            null,
            failure.getCode().getDesc(),
            null,
            durationMs,
            null);
      }
      return Mono.error(failure);
    }
    return Mono.defer(() -> source.callAsync(param))
        .publishOn(agentBlockingScheduler)
        .doOnSuccess(
            block -> {
              if (step == null || handle.isCancelled()) {
                return;
              }
              long durationMs = DelegatedAssignmentCodec.elapsedMillis(startedNanos);
              String rawOutput = extractTextOutput(block);
              boolean isError = block == null || block.getState() == ToolResultState.ERROR;
              String stepStatus =
                  isError
                      ? DelegatedStepStatus.FAILED.getCode()
                      : DelegatedStepStatus.COMPLETED.getCode();
              String materialId = isError ? null : extractMaterialId(toolName, rawOutput);
              String outputPreview = buildOutputPreview(rawOutput, isError);
              safeFinishStep(
                  lease,
                  childId,
                  step.id(),
                  stepStatus,
                  null,
                  outputPreview,
                  materialId,
                  durationMs,
                  "正在整理工具结果");
            })
        .doOnError(
            error -> {
              if (step == null || handle.isCancelled()) {
                return;
              }
              long durationMs = DelegatedAssignmentCodec.elapsedMillis(startedNanos);
              String safeDiag =
                  TraceText.limit(TraceText.scrub(error.getClass().getSimpleName()), 200);
              safeFinishStep(
                  lease,
                  childId,
                  step.id(),
                  DelegatedStepStatus.FAILED.getCode(),
                  null,
                  safeDiag,
                  null,
                  durationMs,
                  null);
            });
  }

  private DelegatedTaskStepView safeRecordStepStart(
      RunLease lease,
      String childId,
      String kind,
      String title,
      String detailSummary,
      String inputJson,
      String activity) {
    try {
      return tasks.recordStepStart(lease, childId, kind, title, detailSummary, inputJson, activity);
    } catch (BusinessException error) {
      if (DelegatedOutcomeFinalizer.isLeaseOrSessionLost(error)) {
        throw error;
      }
      return null;
    }
  }

  private void safeFinishStep(
      RunLease lease,
      String childId,
      String stepId,
      String status,
      String detailSummary,
      String outputPreview,
      String materialId,
      Long durationMs,
      String nextActivity) {
    try {
      tasks.finishStep(
          lease,
          childId,
          stepId,
          status,
          detailSummary,
          outputPreview,
          materialId,
          durationMs,
          nextActivity);
    } catch (BusinessException ignored) {
      /* 单步轨迹收尾遇到租约失活或并发取消时不掩盖主执行结果或异常。 */
    }
  }

  private static String resolveToolTitle(String toolName) {
    return com.donts.backend.agent.infrastructure.engine.AgentTool.find(toolName)
        .map(com.donts.backend.agent.infrastructure.engine.AgentTool::getDesc)
        .orElse(toolName);
  }

  private static String extractTextOutput(ToolResultBlock block) {
    if (block == null || CollectionUtils.isEmpty(block.getOutput())) {
      return "";
    }
    return block.getOutput().stream()
        .filter(TextBlock.class::isInstance)
        .map(TextBlock.class::cast)
        .map(TextBlock::getText)
        .filter(StringUtils::isNotBlank)
        .findFirst()
        .orElse("");
  }

  private static String buildOutputPreview(String rawOutput, boolean isError) {
    if (StringUtils.isBlank(rawOutput)) {
      return null;
    }
    String preview = ToolTracePreview.outputPreview(rawOutput);
    if (!preview.isEmpty()) {
      return preview;
    }
    String scrubbed = isError ? TraceText.scrub(rawOutput) : TraceText.output(rawOutput);
    String limited = TraceText.limit(scrubbed.strip(), MAX_STEP_OUTPUT_CHARS);
    return limited.isEmpty() ? null : limited;
  }
}
