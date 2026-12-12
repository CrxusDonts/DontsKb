package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry.ActiveRunHandle;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.permission.PermissionBehavior;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionMode;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 负责装配派生子 Agent 的白名单只读工具集、权限上下文、{@link ReActAgent} 实例及带取消感知的模型代理。
 */
@RequiredArgsConstructor
final class DelegatedReadOnlyToolset {
  /**
   * 派生子 Agent 固定实例名，用于框架标识与追踪命名。
   */
  private static final String DELEGATE_AGENT_NAME = "DontsKbDelegate";

  /**
   * 用户手动单停子任务时向模型或工具流抛出的取消原因标识。
   */
  static final String CANCELLED_BY_USER_REASON = "delegated_cancelled_by_user";

  /**
   * 统一只读检索工具（search）。
   */
  private final UnifiedSearchTool unifiedSearch;

  /**
   * 只读文档读取工具来源（仅取 read_doc，绝不暴露写入）。
   */
  private final DocumentAuthoringTools documentAuthoring;

  /**
   * 统一只读引用分页读取工具（read_ref）。
   */
  private final UnifiedReadRefTool unifiedReadRef;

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
   * Langfuse OTel 追踪门面。
   */
  private final AgentTracer tracer;

  /**
   * 子工具预算计量与单步轨迹包装器。
   */
  private final DelegatedMeteredToolWrapper meteredWrapper;

  /**
   * 构造只持有白名单只读工具、共享父预算模型及独立内存状态的原生子 {@link ReActAgent}。
   *
   * @param invocation 父调用上下文
   * @param childId 派生子任务 UUID
   * @param handle 进程内单停取消句柄
   * @param tracker 本次子流状态追踪器
   * @param childTimeout 子任务总超时上限
   * @return 装配完成的子 ReActAgent 实例
   */
  ReActAgent createChild(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      Duration childTimeout) {
    Toolkit toolkit = new Toolkit();
    Map<String, AgentTool> candidates = buildReadOnlyCandidates(invocation, childId, handle);
    PermissionContextState.Builder permissions =
        PermissionContextState.builder().mode(PermissionMode.DONT_ASK);
    for (String name : DelegatedAssignmentCodec.ALLOWED_READ_TOOLS) {
      AgentTool source = candidates.get(name);
      if (invocation.snapshot().toolNames().contains(name) && source != null) {
        AgentTool metered = meteredWrapper.wrap(invocation, childId, handle, tracker, source);
        toolkit.registerTool(metered);
        PermissionRule rule =
            new PermissionRule(name, null, PermissionBehavior.ALLOW, "delegation");
        permissions.addAllowRule(name, rule);
      }
    }
    PermissionContextState permissionContext = permissions.build();
    Duration singleRequestTimeout =
        DelegatedAssignmentCodec.resolveRequestDeadline(budgets, invocation, childTimeout);
    ExecutionConfig modelExecution =
        ExecutionConfig.builder().maxAttempts(1).timeout(singleRequestTimeout).build();
    ReActAgent.Builder childBuilder =
        ReActAgent.builder()
            .name(DELEGATE_AGENT_NAME)
            .model(childModel(invocation, handle))
            .sysPrompt(AgentPrompt.DELEGATED_TASK.text())
            .toolkit(toolkit)
            .permissionContext(permissionContext)
            .modelExecutionConfig(modelExecution)
            .maxIters(DelegatedAssignmentCodec.CHILD_ITERATIONS)
            .stateStore(new InMemoryAgentStateStore());
    LangfuseAgentMiddleware tracing = tracer.middleware(DELEGATE_AGENT_NAME);
    if (tracing != null) {
      childBuilder.middleware(tracing);
    }
    return childBuilder.build();
  }

  private Map<String, AgentTool> buildReadOnlyCandidates(
      DelegatedInvocation invocation, String childId, ActiveRunHandle handle) {
    Map<String, AgentTool> candidates = new LinkedHashMap<>();
    RunLease lease = invocation.lease();
    if (unifiedSearch != null) {
      AgentTool searchTool = wrapReadOnlyHandler(invocation, childId, handle, unifiedSearch);
      candidates.put(unifiedSearch.name(), searchTool);
    }
    if (documentAuthoring != null) {
      BooleanSupplier childActive =
          () -> !handle.isCancelled() && invocation.control().keepRunning();
      BooleanSupplier vision =
          invocation.visionSupported() == null ? () -> false : invocation.visionSupported();
      Toolkit docToolkit = documentAuthoring.readOnlyToolkit(lease, childActive, vision);
      putIfPresent(candidates, docToolkit, AgentToolNames.READ_DOC);
    }
    if (unifiedReadRef != null) {
      AgentTool readRefTool = wrapReadOnlyHandler(invocation, childId, handle, unifiedReadRef);
      candidates.put(unifiedReadRef.name(), readRefTool);
    }
    return candidates;
  }

  private static void putIfPresent(Map<String, AgentTool> target, Toolkit source, String toolName) {
    AgentTool tool = source.getTool(toolName);
    if (tool != null) {
      target.put(toolName, tool);
    }
  }

  private <I, O> AgentTool wrapReadOnlyHandler(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      ToolHandler<I, O> handler) {
    Map<String, Object> jsonSchema = handler.inputSchema(true).jsonSchema();
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(handler.name())
            .description(handler.description())
            .readOnly(true)
            .concurrencySafe(handler.concurrencySafe())
            .inputSchema(jsonSchema);
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
        return Mono.fromCallable(
                () -> invokeReadOnlyHandler(invocation, childId, handle, handler, param))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private <I, O> ToolResultBlock invokeReadOnlyHandler(
      DelegatedInvocation invocation,
      String childId,
      ActiveRunHandle handle,
      ToolHandler<I, O> handler,
      ToolCallParam param) {
    ToolUseBlock useBlock = param.getToolUseBlock();
    String rawCallId = useBlock == null ? UUID.randomUUID().toString() : useBlock.getId();
    Map<String, Object> safeArgs = Objects.requireNonNullElse(param.getInput(), Map.of());
    I decoded;
    try {
      decoded = handler.inputSchema(true).decode(safeArgs);
    } catch (BusinessException | IllegalArgumentException invalid) {
      return ToolResultBlock.error("invalid_tool_arguments")
          .withIdAndName(rawCallId, handler.name());
    }
    String inputHash = ContentDigests.sha256(JsonUtils.toCanonicalJson(safeArgs));
    ToolCall call =
        ToolCall.builder()
            .lease(invocation.lease())
            .callId(childId + ":" + rawCallId)
            .toolName(handler.name())
            .inputHash(inputHash)
            .sandboxFiles(null)
            .deadline(invocation.control().deadline())
            .active(() -> !handle.isCancelled() && invocation.control().keepRunning())
            .build();
    ToolOutcome<O> outcome = handler.invoke(decoded, call);
    return toToolResult(rawCallId, handler.name(), outcome);
  }

  private static ToolResultBlock toToolResult(
      String callId, String toolName, ToolOutcome<?> outcome) {
    if (outcome instanceof ToolOutcome.Succeeded<?> ok) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("status", "ok");
      if (ok.summary() != null) {
        body.put("summary", ok.summary());
      }
      body.put("data", ok.value());
      if (!ok.metadata().isEmpty()) {
        body.put("metadata", ok.metadata());
      }
      String json = JsonUtils.toJson(body);
      if (ok.value() instanceof OpenReferenceResult ref && ref.image() != null) {
        TextBlock description = TextBlock.builder().text(json).build();
        return ToolResultBlock.of(List.of(description, OutputInputMessages.imageBlock(ref.image())))
            .withIdAndName(callId, toolName);
      }
      return ToolResultBlock.text(json).withIdAndName(callId, toolName);
    }
    if (outcome instanceof ToolOutcome.Failed<?> failed) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("status", "error");
      body.put("category", failed.category().getCode());
      body.put("code", failed.code());
      body.put("diagnostic", failed.diagnostic());
      body.put("retryable", failed.retryable());
      if (failed.suggestedAction() != null) {
        body.put("suggestedAction", failed.suggestedAction());
      }
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withState(ToolResultState.ERROR)
          .withIdAndName(callId, toolName);
    }
    return ToolResultBlock.error("unsupported_delegated_outcome").withIdAndName(callId, toolName);
  }

  private Model childModel(DelegatedInvocation invocation, ActiveRunHandle handle) {
    return new Model() {
      @Override
      public String getModelName() {
        return invocation.model().getModelName();
      }

      @Override
      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return Flux.defer(
                () -> {
                  DelegatedAssignmentCodec.ensureActive(fence, invocation);
                  if (handle.isCancelled()) {
                    return Flux.error(new CancellationException(CANCELLED_BY_USER_REASON));
                  }
                  return invocation.model().stream(messages, tools, options);
                })
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }
}
