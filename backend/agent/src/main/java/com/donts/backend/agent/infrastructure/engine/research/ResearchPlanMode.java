package com.donts.backend.agent.infrastructure.engine.research;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.middleware.HarnessRuntimeMiddleware;
import io.agentscope.harness.agent.tool.PlanModeTools;
import io.agentscope.harness.agent.workspace.WorkspaceManager;
import io.agentscope.harness.agent.workspace.plan.PlanModeManager;
import java.nio.file.Path;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Mono;

/**
 * 研究始终只读；复用原生计划状态与写入工具，不安装转入 BUILD 的提示和审批工具。
 */
@RequiredArgsConstructor
public final class ResearchPlanMode implements HarnessRuntimeMiddleware {
  /** 原生计划状态与受控工作区协调器。 */
  private final PlanModeManager manager;

  public static ResearchPlanMode attach(Toolkit toolkit, PlanFilesystem filesystem) {
    // 显式空 index，所有计划 I/O 只经过受控 filesystem，不创建宿主索引。
    WorkspaceManager workspace = new WorkspaceManager(Path.of("."), filesystem, null);
    PlanModeManager manager = new PlanModeManager(workspace, PlanModeManager.DEFAULT_PLAN_DIR);
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(PlanModeTools.PLAN_ENTER)
            .description("开启只读研究计划。使用 plan_write 记录研究步骤，完成核验后直接回答结论；研究全程保持只读。")
            .inputSchema(Map.of("type", "object", "properties", Map.of()))
            .readOnly(false)
            .concurrencySafe(false);
    toolkit.registerTool(new Enter(manager, definition));
    toolkit.registerTool(new PlanModeTools.PlanWriteTool(manager));
    return new ResearchPlanMode(manager);
  }

  @Override
  public Mono<String> onSystemPrompt(Agent agent, RuntimeContext context, String prompt) {
    AgentState state = RuntimeContext.resolveAgentState(context, agent);
    String base = prompt == null ? "" : prompt;
    if (!manager.isPlanActive(state)) {
      return Mono.just(base);
    }
    return Mono.just(
        base
            + "\n<system-reminder>研究计划已开启，计划文件："
            + manager.planFilePath(state)
            + "。用 plan_write 记录或更新简短计划；保持只读，完成核验后直接回答研究结论。"
            + "计划只记录研究步骤，不授予任何业务写入或执行权限。</system-reminder>");
  }

  private static final class Enter extends ToolBase {
    /** 与中间件及原生 plan_write 共用的状态协调器。 */
    private final PlanModeManager manager;

    private Enter(PlanModeManager manager, ToolBase.Builder definition) {
      super(definition);
      this.manager = manager;
    }

    @Override
    public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
      AgentState state =
          RuntimeContext.resolveAgentState(parameter.getRuntimeContext(), parameter.getAgent());
      String text =
          state == null
              ? "Error: agent state unavailable."
              : "只读研究计划已开启。用 plan_write 将研究步骤记录到 "
                  + manager.enter(state)
                  + "；完成核验后直接回答结论。研究全程保持只读。";
      return Mono.just(
          ToolResultBlock.text(text)
              .withIdAndName(parameter.getToolUseBlock().getId(), PlanModeTools.PLAN_ENTER));
    }
  }
}
