package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.OutputRef;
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
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 工作台沙箱产物发布工具：仅保留 {@code publish_output}，将沙箱内文件推送到右侧任务工作台「产物」视图，
 * 并在返回给模型的回执 JSON 中附带会话短句柄 {@code handle}（不修改 {@link WorkspaceOutputView} 公开 HTTP 契约）。
 */
@Component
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

  /** 可选注入的会话引用存储端口，用于查询或兜底登记产物的 {@code o<n>} 短句柄。 */
  private final ObjectProvider<ConversationStore> conversations;

  /**
   * 生产装配构造器：同时注入会话引用存储端口，以便发布产物后立即返回 {@code o<n>} 句柄。
   *
   * @param outputs 工作区产物同步服务
   * @param agentBlockingScheduler 阻塞工作线程调度器
   * @param conversations 可选会话存储端口提供者
   */
  @Autowired
  public WorkspaceSandboxTools(
      WorkspaceOutputs outputs,
      Scheduler agentBlockingScheduler,
      ObjectProvider<ConversationStore> conversations) {
    this.outputs = outputs;
    this.agentBlockingScheduler = agentBlockingScheduler;
    this.conversations = conversations;
  }

  /**
   * 兼容既有单测与无会话索引装配的二参构造器。
   *
   * @param outputs 工作区产物同步服务
   * @param agentBlockingScheduler 阻塞工作线程调度器
   */
  public WorkspaceSandboxTools(WorkspaceOutputs outputs, Scheduler agentBlockingScheduler) {
    this(outputs, agentBlockingScheduler, null);
  }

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
                "仅将沙箱内给用户阅读或下载的最终产物（如 outputs/report.html、outputs/chart.png、outputs/data.csv）发布到右侧工作台「产物」视图并返回短句柄 handle；自查截屏、中间脚本与临时数据勿调用；回复正文用 [文件名](dontskb-ref:<handle>) 给出可点击入口。")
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
      String handle = ensureOutputHandle(lease, published);
      return ToolResultBlock.text(JsonUtils.toJson(buildToolResultPayload(published, handle)))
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

  private String ensureOutputHandle(RunLease lease, WorkspaceOutputView published) {
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    if (convStore == null
        || lease == null
        || StringUtils.isBlank(lease.ownerId())
        || StringUtils.isBlank(lease.conversationId())
        || published == null
        || StringUtils.isBlank(published.id())) {
      return null;
    }
    int version = Math.max(1, published.version());
    OutputRef ref =
        new OutputRef(
            lease.taskId(), published.id(), version, published.sha256(), published.relativePath());
    Optional<String> existing =
        convStore.findReferenceHandle(
            lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey());
    if (existing.isPresent() && StringUtils.isNotBlank(existing.get())) {
      return existing.get();
    }
    WorkRefSummary summary =
        WorkRefSummary.builder()
            .ref(ref)
            .title(StringUtils.defaultIfBlank(published.fileName(), published.relativePath()))
            .versionLabel("v" + version)
            .status(published.role())
            .sourceTaskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .touchedAt(published.updatedAt() == null ? Instant.now() : published.updatedAt())
            .build();
    convStore.upsertReference(lease.ownerId(), lease.conversationId(), summary);
    return convStore
        .findReferenceHandle(
            lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey())
        .orElse(null);
  }

  private static Map<String, Object> buildToolResultPayload(
      WorkspaceOutputView published, String handle) {
    Map<String, Object> payload = new LinkedHashMap<>();
    if (StringUtils.isNotBlank(handle)) {
      payload.put("handle", handle);
      payload.put("refLink", MaterialCitationCanonicalizer.REF_SCHEME + handle);
    }
    payload.put("id", published.id());
    payload.put("relativePath", published.relativePath());
    payload.put("workspacePath", published.workspacePath());
    payload.put("fileName", published.fileName());
    payload.put("role", published.role());
    payload.put("contentType", published.contentType());
    payload.put("size", published.size());
    payload.put("sha256", published.sha256());
    payload.put("assetId", published.assetId());
    payload.put("sourceKind", published.sourceKind());
    payload.put("version", published.version());
    payload.put("parentOutputId", published.parentOutputId());
    payload.put("createdAt", published.createdAt());
    payload.put("updatedAt", published.updatedAt());
    return payload;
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
