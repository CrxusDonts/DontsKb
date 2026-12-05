package com.donts.backend.agent.infrastructure.engine.trace;

import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionErrorCode;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.event.*;
import io.agentscope.core.message.ToolUseBlock;
import java.time.Instant;
import java.util.*;

/** 观察每次工具执行，不修改模型看到的输入、输出或错误。 */
public final class ToolExecutionTrace {
  /** 用于识别修正状态的结构化工具响应字段。 */
  private static final String STATUS_FIELD = "status";

  /** 提取防空转目标对象键时依次检查的入参字段名。 */
  private static final List<String> TARGET_KEYS =
      List.of("handle", "documentId", "path", "targetId", "candidateRef", "query");

  /** 在租约保护下写入执行记录。 */
  private final ExecutionHistoryStore tasks;

  /** 当前可信执行上下文。 */
  private final RunLease lease;

  /** 可选防空转守卫，用于保护未经 ToolDispatcher 派发的原生工具。 */
  private final LoopProgressGuard loopGuard;

  /** 按框架调用 ID 索引的结果收集器，各自限制大小。 */
  private final Map<String, Call> calls = new LinkedHashMap<>();

  /** 当前批次是否已触发无进展重复失败中止。 */
  private boolean noProgressStopped;

  public ToolExecutionTrace(ExecutionHistoryStore tasks, RunLease lease, List<ToolUseBlock> input) {
    this(tasks, lease, input, null);
  }

  public ToolExecutionTrace(
      ExecutionHistoryStore tasks,
      RunLease lease,
      List<ToolUseBlock> input,
      LoopProgressGuard loopGuard) {
    this.tasks = tasks;
    this.lease = lease;
    this.loopGuard = loopGuard;
    for (ToolUseBlock tool : input) {
      Call call = new Call(tool);
      calls.put(tool.getId(), call);
      save(call, ExecutionItemStatus.RUNNING.getCode(), null, false);
    }
  }

  /** 是否已由防空转守卫判定当前批次必须中止。 */
  public synchronized boolean isNoProgressStopped() {
    return noProgressStopped;
  }

  public synchronized void accept(AgentEvent event) {
    if (event instanceof ToolResultTextDeltaEvent text) {
      Call call = calls.get(text.getToolCallId());
      if (call != null) {
        int remaining = 16384 - call.output.length();
        call.truncated |= text.getDelta().length() > remaining;
        call.output.append(TraceText.limit(text.getDelta(), Math.max(0, remaining)));
      }
    } else if (event instanceof ToolResultDataDeltaEvent data) {
      Call call = calls.get(data.getToolCallId());
      if (call != null && call.output.length() < 16300) {
        // 图片及其他数据块可能包含 Base64 或私有 URL，不写入记录。
        call.output.append(ToolTracePreview.NON_TEXT_RESULT);
      }
    } else if (event instanceof ToolResultEndEvent end) {
      Call call = calls.get(end.getToolCallId());
      if (call != null && !call.finished) {
        ExecutionItemStatus status =
            switch (end.getState()) {
              case SUCCESS ->
                  correction(call.output.toString())
                      ? ExecutionItemStatus.NEEDS_CORRECTION
                      : ExecutionItemStatus.COMPLETED;
              case ERROR ->
                  correction(call.output.toString())
                      ? ExecutionItemStatus.NEEDS_CORRECTION
                      : ExecutionItemStatus.FAILED;
              case DENIED -> ExecutionItemStatus.REJECTED;
              case INTERRUPTED -> ExecutionItemStatus.INTERRUPTED;
              case RUNNING ->
                  (AgentToolNames.ASK_USER.equals(end.getToolCallName())
                          || AgentToolNames.WRITES.contains(end.getToolCallName()))
                      ? ExecutionItemStatus.WAITING_CONFIRMATION
                      : ExecutionItemStatus.UNKNOWN;
            };
        String errorCode =
            status == ExecutionItemStatus.FAILED
                ? ExecutionErrorCode.TOOL_RETURNED_ERROR.getCode()
                : null;
        errorCode = applyLoopGuard(call, status, errorCode);
        save(call, status.getCode(), errorCode, true);
      }
    }
  }

  public synchronized void failed(Throwable failure) {
    String code =
        failure instanceof BusinessException business
            ? business.getCode().getCode()
            : ExecutionErrorCode.TOOL_EXECUTION_UNCONFIRMED.getCode();
    for (Call call : calls.values()) {
      if (!call.finished) {
        save(call, ExecutionItemStatus.UNKNOWN.getCode(), code, true);
      }
    }
  }

  /** 在工具流被主动取消时，将尚未结束的调用标记为已中断且外部副作用未确认。 */
  public synchronized void cancelled() {
    for (Call call : calls.values()) {
      if (!call.finished) {
        try {
          save(
              call,
              ExecutionItemStatus.INTERRUPTED.getCode(),
              ExecutionErrorCode.TOOL_EXECUTION_UNCONFIRMED.getCode(),
              true);
        } catch (BusinessException lost) {
          if (lost.getCode() != ErrorCode.AGENT_LEASE_LOST
              && lost.getCode() != ErrorCode.UNAUTHENTICATED) {
            throw lost;
          }
          call.finished = true;
        }
      }
    }
  }

  /** 记录由工作流直接发起的实际工具调用。 */
  public synchronized void finishDirect(String callId, String result, String errorCode) {
    Call call = calls.get(callId);
    call.output.append(TraceText.limit(result, 16384));
    call.truncated = result.length() > 16384;
    save(
        call,
        errorCode == null
            ? ExecutionItemStatus.COMPLETED.getCode()
            : ExecutionItemStatus.FAILED.getCode(),
        errorCode,
        true);
  }

  private static boolean correction(String output) {
    try {
      Object value = JsonUtils.fromJson(output, Object.class);
      return value instanceof Map<?, ?> map
          && ExecutionItemStatus.NEEDS_CORRECTION.getCode().equals(map.get(STATUS_FIELD));
    } catch (RuntimeException ignored) {
      return false;
    }
  }

  private String applyLoopGuard(Call call, ExecutionItemStatus status, String currentErrorCode) {
    if (loopGuard == null) {
      return currentErrorCode;
    }
    if (status == ExecutionItemStatus.COMPLETED) {
      loopGuard.recordSuccess(lease, call.tool.getName(), call.targetKey);
      return currentErrorCode;
    }
    if (status != ExecutionItemStatus.FAILED && status != ExecutionItemStatus.NEEDS_CORRECTION) {
      return currentErrorCode;
    }
    ToolFailureCategory category =
        status == ExecutionItemStatus.NEEDS_CORRECTION
            ? ToolFailureCategory.INVALID_ARGUMENTS
            : ToolFailureCategory.INTERNAL_ERROR;
    String diagnostic = ToolTracePreview.outputPreview(TraceText.output(call.output.toString()));
    boolean stop =
        loopGuard.recordFailure(
            lease, call.tool.getName(), call.targetKey, call.inputHash, category, diagnostic);
    if (stop) {
      noProgressStopped = true;
      return TaskBlockerCode.NO_PROGRESS_STOPPED.getCode();
    }
    return currentErrorCode;
  }

  private void save(Call call, String status, String error, boolean finished) {
    String output = TraceText.output(call.output.toString());
    String outputPreview = ToolTracePreview.outputPreview(output);
    if (outputPreview.isEmpty()
        && ExecutionItemStatus.WAITING_CONFIRMATION.getCode().equals(status)) {
      outputPreview = "等待用户回复";
    }
    AgentToolMetadata meta = AgentToolCatalog.resolve(call.tool.getName());
    Integer exitCode =
        finished ? ToolTracePreview.extractExitCode(call.tool.getName(), output) : null;
    ExecutionItem item =
        ExecutionItem.builder()
            .id(call.id)
            .taskId(lease.taskId())
            .callId(call.tool.getId())
            .kind(ExecutionItemKind.TOOL.getCode())
            .name(call.tool.getName())
            .status(status)
            .preview(call.preview)
            .outputPreview(outputPreview)
            .errorCode(error)
            .startedAt(call.started)
            .finishedAt(finished ? Instant.now() : null)
            .durationMillis(finished ? Math.max(0, (System.nanoTime() - call.nano) / 1_000_000) : 0)
            .revision(finished ? 2 : 1)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .workspacePath(call.workspacePath)
            .exitCode(exitCode)
            .build();
    ExecutionItemDetail detail =
        new ExecutionItemDetail(
            item,
            TraceText.limit(call.input, 4096),
            TraceText.limit(output, 16384),
            call.input.length() > 4096,
            call.truncated || output.length() > 16384);
    tasks.toolExecution(lease, detail);
    call.finished = finished;
  }

  /** 一次派发尝试；同名调用的结果互不覆盖。 */
  private static final class Call {
    /** 派发尝试标识，不依赖模型提供的标识。 */
    private final String id = UUID.randomUUID().toString();

    /** 原框架调用，不序列化为 JSON。 */
    private final ToolUseBlock tool;

    /** 仅供展示的脱敏输入。 */
    private final String input;

    /** 从结构化入参提取的单行人类可读摘要。 */
    private final String preview;

    /** 规范化的沙箱工作区相对路径，非文件类工具可空。 */
    private final String workspacePath;

    /** 防空转守卫使用的目标对象键。 */
    private final String targetKey;

    /** 防空转守卫使用的规范化入参摘要。 */
    private final String inputHash;

    /** 实际收到的输出，累积前限制大小。 */
    private final StringBuilder output = new StringBuilder();

    /** 展示用的开始时间。 */
    private final Instant started = Instant.now();

    /** 计算耗时的单调时钟起点。 */
    private final long nano = System.nanoTime();

    /** 是否省略了超出限制的结果字节。 */
    private boolean truncated;

    /** 是否已经收到终态事件。 */
    private boolean finished;

    private Call(ToolUseBlock tool) {
      this.tool = tool;
      Map<String, Object> safeInput = tool.getInput() == null ? Map.of() : tool.getInput();
      Object cleaned = TraceText.clean(safeInput);
      this.input = TraceText.scrub(JsonUtils.toJson(cleaned));
      this.preview = ToolTracePreview.inputPreview(tool.getName(), cleaned);
      this.workspacePath = ToolTracePreview.extractWorkspacePath(tool.getName(), cleaned);
      this.targetKey = extractTargetKey(safeInput);
      this.inputHash = ContentDigests.sha256(JsonUtils.toCanonicalJson(safeInput));
    }

    private static String extractTargetKey(Map<String, Object> args) {
      for (String key : TARGET_KEYS) {
        Object value = args.get(key);
        if (value instanceof String text && !text.isBlank()) {
          return text.strip();
        }
      }
      return "-";
    }
  }
}
