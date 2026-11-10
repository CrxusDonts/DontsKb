package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.middleware.MiddlewareBase;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Scheduler;

@RequiredArgsConstructor
public class TaskExecutionMiddleware implements MiddlewareBase {
  /**
   * 研究任务允许的工具白名单，执行前仍检查任务授权和预算。
   */
  public static final Set<String> TOOLS =
      Set.of(
          "plan_enter",
          "plan_write",
          "load_skill_through_path",
          "search_knowledge",
          "read_document",
          McpTools.LIST,
          McpTools.QUERY);

  /**
   * 权威任务存储，负责租约隔离、执行预算及任务进度。
   */
  private final TaskStore tasks;

  /**
   * 当前执行的可信身份、目标修订与租约边界。
   */
  private final ExecutionLease lease;

  /**
   * 检查执行是否仍获授权并持有有效租约的回调。
   */
  private final BooleanSupplier active;

  /**
   * 承载阻塞调用与事件回调的有界调度器。
   */
  private final Scheduler blocking;

  @Override
  public int order() {
    return 10000;
  }

  @Override
  public Flux<AgentEvent> onActing(
      Agent agent,
      RuntimeContext ctx,
      ActingInput input,
      Function<ActingInput, Flux<AgentEvent>> next) {
    return Flux.defer(
            () -> {
              TaskKind.fromCode(lease.kind());
              // 先检查活动身份与工具ACL并逐项预留预算，再让框架实际执行工具。
              for (ToolUseBlock call : input.toolCalls()) {
                if (!active.getAsBoolean()) {
                  return Flux.error(new CancellationException());
                }
                if (!(lease.kind().equals(TaskKind.AGENT.getCode())
                    ? AgentToolCatalog.NAMES.contains(call.getName())
                    : TOOLS.contains(call.getName())
                        || (lease.kind().equals("edit")
                            && Set.of(EditTools.READ, EditTools.PREPARE).contains(call.getName()))
                        || (lease.kind().equals("action")
                            && Set.of(McpActionTools.LIST, McpActionTools.PREPARE)
                                .contains(call.getName()))
                        || (lease.kind().equals("collect")
                            && Set.of(CaptureTools.READ, CaptureTools.CREATE)
                                .contains(call.getName())))) {
                  return Flux.error(new IllegalStateException("Tool ACL denied"));
                }
                tasks.reserveTool(lease, call.getName());
              }
              return next.apply(input);
            })
        .subscribeOn(blocking);
  }
}
