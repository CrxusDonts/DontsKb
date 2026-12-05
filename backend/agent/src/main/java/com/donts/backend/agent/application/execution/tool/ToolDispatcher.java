package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.opentelemetry.api.trace.Span;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;

/**
 * 统一工具调度器；集中负责启动期去重注册、能力快照与实时会话鉴权、入参一次性解码、审批回执重放、
 * 工具预算预留、防空转守卫与结构化执行轨迹落库。
 */
@Component
public class ToolDispatcher {
  /** 单工具真实执行毫秒耗时 OTel 属性名。 */
  public static final String ATTR_ACTUAL_DURATION_MS = "dontskb.tool.actual_duration_ms";

  /** 执行记录条目类型：工具调用。 */
  private static final String ITEM_KIND_TOOL = "tool";

  /** 执行轨迹的输入详情字符上限。 */
  private static final int INPUT_DETAIL_LIMIT = 4096;

  /** 执行轨迹的输出详情字符上限。 */
  private static final int OUTPUT_DETAIL_LIMIT = 16384;

  /** 工具诊断前缀文本。 */
  private static final String TOOL_PREFIX = "工具 ";

  /** 按工具名索引的不可变处理器注册表。 */
  private final Map<String, ToolHandler<?, ?>> handlers;

  /** 任务工具预算预留端口。 */
  private final TaskBudgetStore budgets;

  /** 结构化执行轨迹持久化端口。 */
  private final ExecutionHistoryStore history;

  /** 审批提案与操作回执查询端口（用于断点恢复重放）。 */
  private final ApprovalStore approvals;

  /** 重复失败防空转守卫。 */
  private final LoopProgressGuard loopGuard;

  /** 设备会话实时有效性校验接口。 */
  private final ExecutionIdentity identity;

  /** 可信系统时钟。 */
  private final Clock clock;

  /**
   * 启动期装配所有 ToolHandler；若检测到重复工具名立即失败阻断启动，防止静默覆盖。
   *
   * @param registeredHandlers Spring 收集的全部工具处理器
   * @param budgets 任务预算存储端口
   * @param history 执行轨迹存储端口
   * @param approvals 审批存储端口
   * @param loopGuard 防空转守卫
   * @param identity 会话实时校验接口
   * @param clock 可信时钟
   */
  public ToolDispatcher(
      List<ToolHandler<?, ?>> registeredHandlers,
      TaskBudgetStore budgets,
      ExecutionHistoryStore history,
      ApprovalStore approvals,
      LoopProgressGuard loopGuard,
      ExecutionIdentity identity,
      Clock clock) {
    Map<String, ToolHandler<?, ?>> index = new LinkedHashMap<>();
    if (registeredHandlers != null) {
      for (ToolHandler<?, ?> handler : registeredHandlers) {
        if (handler == null || handler.name() == null || handler.name().isBlank()) {
          throw new IllegalStateException("ToolHandler name must not be blank");
        }
        String key = handler.name().strip();
        if (index.put(key, handler) != null) {
          throw new IllegalStateException("Duplicate ToolHandler registered for name: " + key);
        }
      }
    }
    this.handlers = Collections.unmodifiableMap(index);
    this.budgets = budgets;
    this.history = history;
    this.approvals = approvals;
    this.loopGuard = loopGuard;
    this.identity = identity;
    this.clock = clock;
  }

  /**
   * 按精确工具名查找已注册处理器。
   *
   * @param toolName 精确工具名
   * @return 对应工具处理器，未注册时返回空
   */
  public Optional<ToolHandler<?, ?>> handler(String toolName) {
    if (toolName == null || toolName.isBlank()) {
      return Optional.empty();
    }
    return Optional.ofNullable(handlers.get(toolName.strip()));
  }

  /**
   * 按任务准入时冻结的能力快照筛选本轮允许暴露给模型的全部处理器。
   *
   * @param snapshot 冻结的能力快照
   * @return 允许使用的工具处理器列表
   */
  public List<ToolHandler<?, ?>> handlersFor(CapabilitySnapshot snapshot) {
    if (snapshot == null || snapshot.toolNames() == null || snapshot.toolNames().isEmpty()) {
      return List.of();
    }
    List<ToolHandler<?, ?>> allowed = new ArrayList<>();
    for (Map.Entry<String, ToolHandler<?, ?>> entry : handlers.entrySet()) {
      if (snapshot.toolNames().contains(entry.getKey())) {
        allowed.add(entry.getValue());
      }
    }
    return List.copyOf(allowed);
  }

  /**
   * 返回当前调度器接管的全部精确工具名称集合，供适配层避免重复扣减预算或重复记账。
   *
   * @return 只读工具名集合
   */
  public Set<String> registeredNames() {
    return handlers.keySet();
  }

  /**
   * 返回统一防空转守卫实例，供原生执行中间件保护非调度器工具而不重复计数。
   *
   * @return 进程内共享的防空转守卫
   */
  public LoopProgressGuard loopGuard() {
    return loopGuard;
  }

  /**
   * 统一执行单次工具调用：鉴权与能力核对 -> 审批回执重放 -> 参数解码 -> 预算预留 -> 执行 -> 防空转 -> 轨迹落库。
   *
   * @param lease 当前运行可信租约
   * @param snapshot 冻结的能力快照
   * @param callId 框架分配的稳定调用标识
   * @param toolName 目标工具名
   * @param rawArguments 模型传入的原始参数
   * @param control 取消与截止时刻控制句柄
   * @param trustedRecovery 是否处于受信任断点恢复路径
   * @return 封闭结构化工具执行结果
   */
  public ToolOutcome<?> dispatch(
      RunLease lease,
      CapabilitySnapshot snapshot,
      String callId,
      String toolName,
      Map<String, Object> rawArguments,
      RunControl control,
      boolean trustedRecovery) {
    return dispatch(
        lease, snapshot, callId, toolName, rawArguments, control, trustedRecovery, null);
  }

  public ToolOutcome<?> dispatch(
      RunLease lease,
      CapabilitySnapshot snapshot,
      String callId,
      String toolName,
      Map<String, Object> rawArguments,
      RunControl control,
      boolean trustedRecovery,
      SandboxFiles sandboxFiles) {
    // 1. 先检查实时会话有效性与运行取消控制，防止撤销会话或已取消运行继续派发工具。
    SessionReference session = new SessionReference(lease.ownerId(), lease.sessionDigest());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (control != null && !control.keepRunning()) {
      throw new CancellationException("Run control requested stop");
    }
    ToolHandler<?, ?> handler = handlers.get(toolName);
    if (handler == null
        || snapshot == null
        || snapshot.toolNames() == null
        || !snapshot.toolNames().contains(toolName)) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.PERMISSION_DENIED,
          "tool_not_authorized",
          "当前任务能力快照未授权调用工具：" + toolName,
          false,
          "仅可使用本轮冻结能力清单中声明的工具。");
    }

    // 2. 规范化参数并计算稳定 SHA-256 指纹，供幂等预算、审批重放和防空转共用。
    Map<String, Object> safeArgs = rawArguments == null ? Map.of() : rawArguments;
    String canonicalInput = JsonUtils.toCanonicalJson(safeArgs);
    String inputHash = ContentDigests.sha256(canonicalInput);
    String normalizedCallId =
        callId == null || callId.isBlank() ? UUID.randomUUID().toString() : callId.strip();

    // 3. 需审批或用户交互类工具在恢复时先检查已存在的提案回执：已应用则直接重放，未知则阻断重发。
    if (trustedRecovery && requiresApprovalReplay(handler.accessMode())) {
      Optional<ToolOutcome<?>> replayed = checkApprovalReplay(lease, normalizedCallId);
      if (replayed.isPresent()) {
        return replayed.get();
      }
    }

    // 4. 在预算预留和执行之前落库 RUNNING 轨迹，并按 Schema 一次性解码强类型参数。
    Instant startedAt = clock.instant();
    String itemId = deterministicItemId(lease, normalizedCallId);
    TraceInput historyInput = traceInput(handler, safeArgs);
    recordRunning(lease, itemId, normalizedCallId, toolName, historyInput, startedAt);

    Object decoded;
    try {
      decoded = handler.schema(snapshot.sandboxEnabled()).decode(safeArgs);
    } catch (BusinessException | IllegalArgumentException invalid) {
      ToolOutcome<?> failed =
          new ToolOutcome.Failed<>(
              ToolFailureCategory.INVALID_ARGUMENTS,
              "invalid_tool_arguments",
              TOOL_PREFIX + toolName + " 参数校验失败：" + safeMessage(invalid),
              true,
              "请核对工具 JSON Schema 修正参数后重试。");
      ToolOutcome<?> guarded =
          applyLoopGuard(lease, toolName, extractTargetKey(safeArgs), inputHash, failed);
      recordTerminal(lease, itemId, normalizedCallId, toolName, historyInput, startedAt, guarded);
      return guarded;
    }

    // 5. 按任务工具预算策略原子预留额度；耗尽时返回明确不可重试失败并写回轨迹。
    boolean ask = requiresApprovalReplay(handler.accessMode());
    try {
      budgets.reserveTool(lease, toolName, normalizedCallId, inputHash, ask, trustedRecovery);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
        ToolOutcome<?> exhausted =
            new ToolOutcome.Failed<>(
                ToolFailureCategory.BUDGET_EXHAUSTED,
                ErrorCode.AGENT_BUDGET_EXHAUSTED.getCode(),
                "本轮任务的工具调用预算已耗尽，无法继续执行 " + toolName + "。",
                false,
                "请基于已有权威事实收敛并向用户汇报当前成果与缺口。");
        recordTerminal(
            lease, itemId, normalizedCallId, toolName, historyInput, startedAt, exhausted);
        return exhausted;
      }
      throw failure;
    }

    // 6. 构造可信调用上下文并执行具体处理器，再经防空转守卫判定后落终态执行轨迹。
    ToolCall call =
        ToolCall.builder()
            .lease(lease)
            .callId(normalizedCallId)
            .toolName(toolName)
            .inputHash(inputHash)
            .sandboxFiles(snapshot.sandboxEnabled() ? sandboxFiles : null)
            .deadline(control == null ? null : control.deadline())
            .active(() -> control == null || control.keepRunning())
            .build();
    ToolOutcome<?> rawOutcome = invokeMeasured(handler, decoded, call);
    ToolOutcome<?> finalOutcome =
        applyLoopGuard(lease, toolName, extractTargetKey(safeArgs), inputHash, rawOutcome);
    recordTerminal(
        lease, itemId, normalizedCallId, toolName, historyInput, startedAt, finalOutcome);
    return finalOutcome;
  }

  private static TraceInput traceInput(ToolHandler<?, ?> handler, Map<String, Object> arguments) {
    Object cleaned = handler.traceArguments() ? TraceText.clean(arguments) : Map.of();
    return new TraceInput(
        TraceText.scrub(JsonUtils.toJson(cleaned)),
        ToolTracePreview.inputPreview(handler.name(), cleaned),
        ToolTracePreview.extractWorkspacePath(handler.name(), cleaned));
  }

  private Optional<ToolOutcome<?>> checkApprovalReplay(RunLease lease, String callId) {
    Optional<ProposalSummary> existing =
        approvals.byCall(lease.ownerId(), lease.taskId(), lease.goalRevision(), callId);
    if (existing.isEmpty()) {
      return Optional.empty();
    }
    ProposalSummary proposal = existing.get();
    ProposalStatus status = ProposalStatus.fromCode(proposal.status());
    if (status == ProposalStatus.APPLIED) {
      OperationReceipt receipt = proposal.receipt();
      ProposalRef ref = new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId());
      Map<String, Object> metadata = new LinkedHashMap<>();
      metadata.put("replayed", true);
      metadata.put("proposalId", proposal.id());
      if (receipt != null && receipt.operationId() != null) {
        metadata.put("operationId", receipt.operationId());
      }
      return Optional.of(
          new ToolOutcome.Succeeded<>(
              receipt != null ? receipt : proposal, "已复用该调用此前批准并落地的权威回执。", List.of(ref), metadata));
    }
    if (status == ProposalStatus.EXECUTING || status == ProposalStatus.UNKNOWN) {
      ProposalRef ref = new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId());
      String opId = proposal.receipt() == null ? proposal.id() : proposal.receipt().operationId();
      return Optional.of(
          new ToolOutcome.OutcomeUnknown<>(callId, opId, ref, "原批准操作正在执行或远端结果未知，禁止自动重放，请先核实原操作。"));
    }
    if (status == ProposalStatus.PENDING) {
      return Optional.of(
          new ToolOutcome.AwaitingDecision<>(
              callId, proposal.id(), proposal.kind(), proposal.summary()));
    }
    return Optional.empty();
  }

  private ToolOutcome<?> invokeMeasured(
      ToolHandler<?, ?> handler, Object decodedInput, ToolCall call) {
    long invokeStartNanos = System.nanoTime();
    try {
      return invokeSafely(handler, decodedInput, call);
    } finally {
      Span activeSpan = Span.current();
      if (activeSpan.getSpanContext().isValid()) {
        long actualMs =
            Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - invokeStartNanos));
        activeSpan.setAttribute(ATTR_ACTUAL_DURATION_MS, actualMs);
      }
    }
  }

  @SuppressWarnings("unchecked")
  private <I, O> ToolOutcome<?> invokeSafely(
      ToolHandler<I, O> handler, Object decodedInput, ToolCall call) {
    try {
      return handler.invoke((I) decodedInput, call);
    } catch (CancellationException | SandboxFailure cancelled) {
      throw cancelled;
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.UNAUTHENTICATED
          || failure.getCode() == ErrorCode.AGENT_LEASE_LOST) {
        throw failure;
      }
      return classifyBusinessFailure(handler.name(), failure);
    } catch (RuntimeException unexpected) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.INTERNAL_ERROR,
          "tool_execution_error",
          TOOL_PREFIX + handler.name() + " 执行异常，请检查条件后处理。",
          false,
          "避免原样重复调用，可检查已有事实或向用户说明问题。");
    }
  }

  private ToolOutcome<?> applyLoopGuard(
      RunLease lease, String toolName, String targetKey, String inputHash, ToolOutcome<?> outcome) {
    if (outcome instanceof ToolOutcome.Succeeded<?>) {
      loopGuard.recordSuccess(lease, toolName, targetKey);
      return outcome;
    }
    if (outcome instanceof ToolOutcome.Failed<?> failed) {
      boolean stop =
          loopGuard.recordFailure(
              lease, toolName, targetKey, inputHash, failed.category(), failed.diagnostic());
      if (stop) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.NO_PROGRESS,
            TaskBlockerCode.NO_PROGRESS_STOPPED.getCode(),
            TOOL_PREFIX + toolName + " 因相同原因连续失败且无新进展，已由防空转守卫停止：" + failed.diagnostic(),
            false,
            "请勿继续重复相同调用，请基于已有成果向用户说明阻塞原因与下一步建议。");
      }
    }
    return outcome;
  }

  private void recordRunning(
      RunLease lease,
      String itemId,
      String callId,
      String toolName,
      TraceInput historyInput,
      Instant startedAt) {
    TextClip inputClip = clip(historyInput.text(), INPUT_DETAIL_LIMIT);
    AgentToolMetadata meta = AgentToolCatalog.resolve(toolName);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(itemId)
            .taskId(lease.taskId())
            .callId(callId)
            .kind(ITEM_KIND_TOOL)
            .name(toolName)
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
  }

  private void recordTerminal(
      RunLease lease,
      String itemId,
      String callId,
      String toolName,
      TraceInput historyInput,
      Instant startedAt,
      ToolOutcome<?> outcome) {
    Instant finishedAt = clock.instant();
    long durationMillis = Math.max(0L, Duration.between(startedAt, finishedAt).toMillis());
    String status;
    String errorCode = null;
    String rawOutput;
    if (outcome instanceof ToolOutcome.Succeeded<?> ok) {
      status = ExecutionItemStatus.COMPLETED.getCode();
      rawOutput =
          ok.summary() != null && !ok.summary().isBlank()
              ? ok.summary()
              : JsonUtils.toJson(ok.value());
    } else if (outcome instanceof ToolOutcome.NeedsCorrection<?> correction) {
      status = ExecutionItemStatus.NEEDS_CORRECTION.getCode();
      errorCode = correction.code();
      rawOutput = JsonUtils.toJson(correction.diagnostic());
    } else if (outcome instanceof ToolOutcome.AwaitingDecision<?> pending) {
      status = ExecutionItemStatus.WAITING_CONFIRMATION.getCode();
      rawOutput = pending.summary() != null ? pending.summary() : pending.proposalId();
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
    TextClip inputClip = clip(historyInput.text(), INPUT_DETAIL_LIMIT);
    TextClip outputClip = clip(historyOutput, OUTPUT_DETAIL_LIMIT);
    AgentToolMetadata meta = AgentToolCatalog.resolve(toolName);
    Integer exitCode = ToolTracePreview.extractExitCode(toolName, historyOutput);
    ExecutionItem item =
        ExecutionItem.builder()
            .id(itemId)
            .taskId(lease.taskId())
            .callId(callId)
            .kind(ITEM_KIND_TOOL)
            .name(toolName)
            .status(status)
            .preview(historyInput.preview())
            .outputPreview(ToolTracePreview.outputPreview(historyOutput))
            .errorCode(errorCode)
            .durationMillis(durationMillis)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .revision(2)
            .retryOf(null)
            .displayLabel(meta.displayLabel())
            .category(meta.category().getCode())
            .batchable(meta.batchable())
            .workspacePath(historyInput.workspacePath())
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

  private static ToolOutcome.Failed<Object> classifyBusinessFailure(
      String toolName, BusinessException failure) {
    ErrorCode code = failure.getCode();
    ToolFailureCategory category =
        switch (code) {
          case INVALID_INPUT -> ToolFailureCategory.INVALID_ARGUMENTS;
          case NOT_FOUND -> ToolFailureCategory.NOT_FOUND;
          case DEVICE_AUTHORIZATION_DENIED -> ToolFailureCategory.PERMISSION_DENIED;
          case RATE_LIMITED -> ToolFailureCategory.RATE_LIMITED;
          case REVISION_CONFLICT, OPERATION_CONFLICT -> ToolFailureCategory.STALE_VERSION;
          case AGENT_BUDGET_EXHAUSTED -> ToolFailureCategory.BUDGET_EXHAUSTED;
          case DEPENDENCY_UNAVAILABLE -> ToolFailureCategory.TRANSIENT_IO;
          default -> ToolFailureCategory.INTERNAL_ERROR;
        };
    boolean retryable =
        category == ToolFailureCategory.INVALID_ARGUMENTS
            || category == ToolFailureCategory.STALE_VERSION
            || category == ToolFailureCategory.RATE_LIMITED
            || category == ToolFailureCategory.TRANSIENT_IO;
    return new ToolOutcome.Failed<>(
        category,
        code.getCode(),
        TOOL_PREFIX + toolName + " 执行受阻（" + code.getDesc() + "）。",
        retryable,
        retryable ? "请核对最新版本或修正参数后重试。" : "请停止重复该调用并向用户说明受阻原因。");
  }

  private static boolean requiresApprovalReplay(ToolAccessMode mode) {
    return mode == ToolAccessMode.APPROVAL_REQUIRED || mode == ToolAccessMode.USER_INTERACTION;
  }

  private static String extractTargetKey(Map<String, Object> args) {
    for (String key :
        List.of("handle", "documentId", "path", "targetId", "candidateRef", "query")) {
      Object value = args.get(key);
      if (value instanceof String text && !text.isBlank()) {
        return text.strip();
      }
    }
    return "-";
  }

  private static String deterministicItemId(RunLease lease, String callId) {
    String seed = lease.taskId() + ":" + lease.runId() + ":" + callId;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }

  private static String safeMessage(Exception failure) {
    if (failure instanceof BusinessException business) {
      return business.getCode().getDesc();
    }
    String message = failure.getMessage();
    return message == null || message.isBlank() ? failure.getClass().getSimpleName() : message;
  }

  private static TextClip clip(String value, int maxChars) {
    String safe = value == null ? "" : value;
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
