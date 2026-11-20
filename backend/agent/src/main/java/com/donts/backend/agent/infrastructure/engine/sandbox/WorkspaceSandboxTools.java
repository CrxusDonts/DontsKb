package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 工作台与材料同步沙箱工具：主动发布产物至右侧工作台、将新读文章/收集材料增量同步进沙箱 inputs/。
 */
@Component
@RequiredArgsConstructor
public class WorkspaceSandboxTools {
  /** 沙箱路径参数名。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /** 指定同步的材料或文档标识列表参数名。 */
  private static final String FIELD_MATERIAL_IDS = "materialIds";

  /** 需中止循环的致命沙箱错误集合。 */
  private static final Set<SandboxFailureCode> RETHROWABLE_FAILURES =
      Set.of(
          SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN,
          SandboxFailureCode.SANDBOX_CREATION_UNKNOWN,
          SandboxFailureCode.SANDBOX_CLEANUP_PENDING,
          SandboxFailureCode.SANDBOX_DEADLINE);

  /** 工作区产物同步服务。 */
  private final WorkspaceOutputs outputs;

  /** 沙箱输入投影服务。 */
  private final WorkspaceFiles files;

  /** 阻塞工作线程调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** 按快照授权向工具箱注册工作台增强工具。 */
  public void attach(
      Toolkit toolkit,
      ExecutionLease lease,
      DemandSandbox sandbox,
      BooleanSupplier active,
      Set<String> allowedTools) {
    if (allowedTools.contains(AgentTool.PUBLISH_WORKSPACE_OUTPUT.getCode())) {
      registerPublish(toolkit, lease, sandbox, active);
    }
    if (allowedTools.contains(AgentTool.SYNC_MATERIALS_TO_SANDBOX.getCode())) {
      registerSyncMaterials(toolkit, lease, sandbox, active);
    }
  }

  private void registerPublish(
      Toolkit toolkit, ExecutionLease lease, DemandSandbox sandbox, BooleanSupplier active) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentTool.PUBLISH_WORKSPACE_OUTPUT.getCode())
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
            return Mono.fromCallable(() -> publish(lease, sandbox, active, call))
                .doOnError(sandbox::recordFatal)
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerSyncMaterials(
      Toolkit toolkit, ExecutionLease lease, DemandSandbox sandbox, BooleanSupplier active) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentTool.SYNC_MATERIALS_TO_SANDBOX.getCode())
            .description(
                "将任务中途通过 read_document / read_capture 新读取并冻结的文章、收集卡片及其内嵌图片同步到沙箱只读目录 inputs/，并刷新 inputs/manifest.json。不传 materialIds 时自动同步全部尚未投影的材料。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(FIELD_MATERIAL_IDS, ToolSchemas.array(ToolSchemas.string(), 50)),
                    List.of()));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> syncMaterials(lease, sandbox, active, call))
                .doOnError(sandbox::recordFatal)
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private ToolResultBlock publish(
      ExecutionLease lease, DemandSandbox sandbox, BooleanSupplier active, ToolCallParam call)
      throws Exception {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !input.keySet().equals(Set.of(FIELD_SANDBOX_PATH))
          || !(input.get(FIELD_SANDBOX_PATH) instanceof String path)
          || path.isBlank()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      E2bRunSession session = sandbox.session();
      byte[] bytes = session.sandbox().downloadFile(path);
      WorkspaceOutputView published =
          outputs.publishExplicit(lease, session.getRun().id(), path, bytes);
      return ToolResultBlock.text(JsonUtils.toJson(published))
          .withIdAndName(
              call.getToolUseBlock().getId(), AgentTool.PUBLISH_WORKSPACE_OUTPUT.getCode());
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

  private ToolResultBlock syncMaterials(
      ExecutionLease lease, DemandSandbox sandbox, BooleanSupplier active, ToolCallParam call)
      throws Exception {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    try {
      Map<String, Object> input = call.getInput() == null ? Map.of() : call.getInput();
      List<String> filterIds = new ArrayList<>();
      if (input.containsKey(FIELD_MATERIAL_IDS)) {
        if (!(input.get(FIELD_MATERIAL_IDS) instanceof List<?> rawList)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        for (Object item : rawList) {
          if (!(item instanceof String id) || id.isBlank()) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          filterIds.add(id);
        }
      }
      E2bRunSession session = sandbox.session();
      List<Map<String, Object>> synced =
          files.syncMaterials(lease, session.sandbox(), sandbox.projectedMaterialIds(), filterIds);
      Map<String, Object> payload = new LinkedHashMap<>();
      payload.put("syncedCount", synced.size());
      payload.put("synced", synced);
      payload.put("manifestPath", "inputs/manifest.json");
      return ToolResultBlock.text(JsonUtils.toJson(payload))
          .withIdAndName(
              call.getToolUseBlock().getId(), AgentTool.SYNC_MATERIALS_TO_SANDBOX.getCode());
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
    return Set.of(
            ErrorCode.AGENT_LEASE_LOST, ErrorCode.UNAUTHENTICATED, ErrorCode.AGENT_BUDGET_EXHAUSTED)
        .contains(error.getCode());
  }

  private static ToolResultBlock problem(ToolCallParam call, String code) {
    String json =
        JsonUtils.toJson(
            Map.of("status", "needs_correction", "code", code, "message", "请检查沙箱路径或材料标识后重试。"));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }
}
