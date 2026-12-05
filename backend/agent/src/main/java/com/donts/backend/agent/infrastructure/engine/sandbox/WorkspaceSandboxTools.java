package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.opentelemetry.context.Context;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 工作台沙箱产物发布工具：仅保留 {@code publish_output}，将沙箱内文件推送到右侧任务工作台「产物」视图。
 */
@Component
@RequiredArgsConstructor
public class WorkspaceSandboxTools {
  /** 沙箱路径参数名。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /**
   * 需中止循环的致命沙箱错误集合。
   */
  private static final Set<SandboxFailureCode> RETHROWABLE_FAILURES =
      Set.of(
          SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN,
          SandboxFailureCode.SANDBOX_CREATION_UNKNOWN,
          SandboxFailureCode.SANDBOX_CLEANUP_PENDING,
          SandboxFailureCode.SANDBOX_DEADLINE);

  /**
   * 需直接向上透传中断推理的致命业务控制错误集合。
   */
  private static final Set<ErrorCode> FATAL_BUSINESS_ERRORS =
      Set.of(
          ErrorCode.AGENT_LEASE_LOST, ErrorCode.UNAUTHENTICATED, ErrorCode.AGENT_BUDGET_EXHAUSTED);

  /** 工作区产物同步服务。 */
  private final WorkspaceOutputs outputs;

  /** 阻塞工作线程调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 按快照授权向工具箱注册工作台产物发布工具。
   *
   * @param toolkit 目标工具箱
   * @param lease 当前运行租约
   * @param sandbox 按需沙箱门面
   * @param active 取消信号检查器
   * @param allowedTools 冻结快照允许的工具名集合
   */
  public void attach(
      Toolkit toolkit,
      RunLease lease,
      DemandSandbox sandbox,
      BooleanSupplier active,
      Set<String> allowedTools) {
    if (allowedTools.contains(AgentTool.PUBLISH_OUTPUT.getCode())) {
      registerPublish(toolkit, lease, sandbox, active);
    }
  }

  private void registerPublish(
      Toolkit toolkit, RunLease lease, DemandSandbox sandbox, BooleanSupplier active) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentTool.PUBLISH_OUTPUT.getCode())
            .description(
                "主动将沙箱工作区内的文件（如 outputs/chart.png、outputs/report.html、outputs/data.csv）发布到右侧任务工作台「产物」视图，立即呈现给用户预览与下载。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(FIELD_SANDBOX_PATH, ToolSchemas.string()), List.of(FIELD_SANDBOX_PATH)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.deferContextual(
                ctxView -> {
                  Context otelContext = AgentTracer.resolveOtelContext(ctxView);
                  long startedNanos = System.nanoTime();
                  String callId =
                      call == null || call.getToolUseBlock() == null
                          ? null
                          : call.getToolUseBlock().getId();
                  return Mono.fromCallable(() -> publish(lease, sandbox, active, call))
                      .doOnError(sandbox::recordFatal)
                      .subscribeOn(agentBlockingScheduler)
                      .doFinally(
                          ignored -> {
                            long actualMs =
                                Math.max(
                                    0L,
                                    TimeUnit.NANOSECONDS.toMillis(
                                        System.nanoTime() - startedNanos));
                            AgentTracer.recordToolActualDuration(otelContext, callId, actualMs);
                          });
                });
          }
        });
  }

  private ToolResultBlock publish(
      RunLease lease, DemandSandbox sandbox, BooleanSupplier active, ToolCallParam call)
      throws Exception {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !input.keySet().equals(Set.of(FIELD_SANDBOX_PATH))
          || !(input.get(FIELD_SANDBOX_PATH) instanceof String path)
          || StringUtils.isBlank(path)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      E2bRunSession session = sandbox.session();
      byte[] bytes = session.sandbox().downloadFile(path);
      WorkspaceOutputView published =
          outputs.publishExplicit(lease, session.getRun().id(), path, bytes);
      return ToolResultBlock.text(JsonUtils.toJson(published))
          .withIdAndName(call.getToolUseBlock().getId(), AgentTool.PUBLISH_OUTPUT.getCode());
    } catch (BusinessException error) {
      if (isFatalBusiness(error)) {
        throw error;
      }
      return problem(call, error.getCode().getCode());
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(RETHROWABLE_FAILURES::contains)
          .isPresent()) {
        throw failed;
      }
      return problem(call, failed.getCode());
    }
  }

  private static boolean isFatalBusiness(BusinessException error) {
    return FATAL_BUSINESS_ERRORS.contains(error.getCode());
  }

  private static ToolResultBlock problem(ToolCallParam call, String code) {
    String json =
        JsonUtils.toJson(
            Map.of("status", "needs_correction", "code", code, "message", "请检查沙箱路径后重试。"));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }
}
