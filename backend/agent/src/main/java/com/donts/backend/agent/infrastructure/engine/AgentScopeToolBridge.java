package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * AgentScope 工具协议桥接器；将应用层 ToolHandler + ToolDispatcher 适配为 SDK 的 ToolBase，
 * 屏蔽第三方框架类型，并把封闭的 ToolOutcome 转换为结构化 ToolResultBlock 或原生挂起信号。
 */
@Component
@RequiredArgsConstructor
public class AgentScopeToolBridge {
  /** 结构化响应字段：状态。 */
  private static final String FIELD_STATUS = "status";

  /** 结构化响应字段：诊断文本。 */
  private static final String FIELD_DIAGNOSTIC = "diagnostic";

  /** 应用层统一工具调度器。 */
  private final ToolDispatcher dispatcher;

  /** 隔离阻塞 I/O 与数据库读写的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 按当前冻结能力快照将所有由 ToolDispatcher 管理的工具处理器注册进 AgentScope Toolkit。
   *
   * @param toolkit 目标框架工具箱
   * @param lease 本次运行可信租约
   * @param snapshot 准入时冻结的能力快照
   * @param control 运行取消与截止时刻控制句柄
   * @param pendingDecision 若工具触发等待审批/澄清时记录该结果
   * @param unknownOutcome 若工具触发外部结果未知时记录该结果
   */
  public void attach(
      Toolkit toolkit,
      RunLease lease,
      CapabilitySnapshot snapshot,
      RunControl control,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> pendingDecision,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> unknownOutcome) {
    List<ToolHandler<?, ?>> handlers = dispatcher.handlersFor(snapshot);
    for (ToolHandler<?, ?> handler : handlers) {
      boolean readOnly = handler.accessMode() == ToolAccessMode.READ_ONLY;
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(handler.name())
              .description(handler.description())
              .readOnly(readOnly)
              .concurrencySafe(readOnly)
              .inputSchema(handler.schema().jsonSchema());
      ToolBase bridged =
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              return Mono.fromCallable(
                      () ->
                          invoke(
                              handler.name(),
                              lease,
                              snapshot,
                              control,
                              param,
                              pendingDecision,
                              unknownOutcome))
                  .subscribeOn(agentBlockingScheduler);
            }
          };
      toolkit.registerTool(bridged);
    }
  }

  private ToolResultBlock invoke(
      String toolName,
      RunLease lease,
      CapabilitySnapshot snapshot,
      RunControl control,
      ToolCallParam param,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> pendingDecision,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> unknownOutcome) {
    ToolUseBlock call = param.getToolUseBlock();
    // 1. 检查当前恢复上下文是否允许受信任回放，再交由统一调度器完成鉴权、解码、预算与执行。
    TrustedAskResumption trusted =
        param.getRuntimeContext() == null
            ? null
            : param.getRuntimeContext().get(TrustedAskResumption.class);
    boolean trustedRecovery = trusted != null && trusted.consume(call);
    ToolOutcome<?> outcome =
        dispatcher.dispatch(
            lease, snapshot, call.getId(), toolName, param.getInput(), control, trustedRecovery);
    // 2. 将封闭的 ToolOutcome 转换为框架可消费的 ToolResultBlock 或原生挂起异常。
    return toResultBlock(call, outcome, pendingDecision, unknownOutcome);
  }

  private static ToolResultBlock toResultBlock(
      ToolUseBlock call,
      ToolOutcome<?> outcome,
      AtomicReference<ToolOutcome.AwaitingDecision<?>> pendingDecision,
      AtomicReference<ToolOutcome.OutcomeUnknown<?>> unknownOutcome) {
    if (outcome instanceof ToolOutcome.Succeeded<?> ok) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put(FIELD_STATUS, "ok");
      if (ok.summary() != null) {
        body.put("summary", ok.summary());
      }
      body.put("data", ok.value());
      if (!ok.metadata().isEmpty()) {
        body.put("metadata", ok.metadata());
      }
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withIdAndName(call.getId(), call.getName());
    }
    if (outcome instanceof ToolOutcome.AwaitingDecision<?> awaiting) {
      pendingDecision.compareAndSet(null, awaiting);
      throw new ToolSuspendException("awaiting_decision:" + awaiting.proposalId());
    }
    if (outcome instanceof ToolOutcome.OutcomeUnknown<?> unknown) {
      unknownOutcome.compareAndSet(null, unknown);
      Map<String, Object> body = new LinkedHashMap<>();
      body.put(FIELD_STATUS, "outcome_unknown");
      body.put("operationId", unknown.operationId());
      body.put(FIELD_DIAGNOSTIC, unknown.diagnostic());
      return ToolResultBlock.text(JsonUtils.toJson(body))
          .withState(ToolResultState.ERROR)
          .withIdAndName(call.getId(), call.getName());
    }
    ToolOutcome.Failed<?> failed = (ToolOutcome.Failed<?>) outcome;
    Map<String, Object> body = new LinkedHashMap<>();
    body.put(FIELD_STATUS, "error");
    body.put("category", failed.category().getCode());
    body.put("code", failed.code());
    body.put(FIELD_DIAGNOSTIC, failed.diagnostic());
    body.put("retryable", failed.retryable());
    if (failed.suggestedAction() != null) {
      body.put("suggestedAction", failed.suggestedAction());
    }
    return ToolResultBlock.text(JsonUtils.toJson(body))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getId(), call.getName());
  }
}
