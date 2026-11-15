package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.EDIT_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.EXECUTE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.WRITE_FILE;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.engine.AgentToolCatalog;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Consumer;
import reactor.core.publisher.Mono;

/**
 * 保留框架工具schema和实现，仅增加可信执行标记与只读输入目录保护。
 */
public final class SandboxToolBindings {
  private SandboxToolBindings() {}

  public static void bind(Toolkit toolkit) {
    bind(toolkit, ignored -> {});
  }

  public static void bind(Toolkit toolkit, Consumer<ToolCallParam> beforeMutation) {
    bind(toolkit, beforeMutation, ignored -> {});
  }

  public static void bind(
      Toolkit toolkit, Consumer<ToolCallParam> beforeMutation, Consumer<Throwable> fatal) {
    for (String name : AgentToolCatalog.SANDBOX_FILESYSTEM_NAMES) {
      AgentTool original = toolkit.getTool(name);
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(name)
              .description(original.getDescription())
              .inputSchema(original.getParameters())
              .readOnly(original.isReadOnly())
              .concurrencySafe(false);
      toolkit.removeTool(name);
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
              return Mono.defer(
                      () -> {
                        boolean mutation =
                            name.equals(WRITE_FILE.getCode()) || name.equals(EDIT_FILE.getCode());
                        if (mutation && parameter.getInput() != null) {
                          for (Map.Entry<String, Object> argument :
                              parameter.getInput().entrySet()) {
                            if (argument.getKey().toLowerCase(Locale.ROOT).contains("path")
                                && argument.getValue() instanceof String path) {
                              String relative = WorkspacePaths.relative(path);
                              if (relative.equals("inputs")
                                  || relative.startsWith("inputs/")
                                  || relative.equals("skills")
                                  || relative.startsWith("skills/")) {
                                return Mono.error(
                                    new IllegalArgumentException(
                                        SandboxFailureCode.WORKSPACE_READ_ONLY_INPUT.getCode()));
                              }
                            }
                          }
                        }
                        if (name.equals(EXECUTE.getCode())) {
                          beforeMutation.accept(parameter);
                        }
                        RuntimeContext.Builder contextBuilder =
                            RuntimeContext.builder(parameter.getRuntimeContext());
                        if (name.equals(EXECUTE.getCode())) {
                          contextBuilder.put(
                              FencedSandbox.COMMAND, parameter.getToolUseBlock().getId());
                        }
                        if (mutation) {
                          contextBuilder.put(FencedSandbox.MUTATION, true);
                        }
                        RuntimeContext context = contextBuilder.build();
                        ToolCallParam call =
                            ToolCallParam.builder(parameter).runtimeContext(context).build();
                        return original
                            .callAsync(call)
                            .doOnNext(
                                result -> {
                                  if (mutation
                                      && !result.isSuspended()
                                      && (result.getState() == ToolResultState.SUCCESS
                                          || result.getState() == ToolResultState.RUNNING)) {
                                    beforeMutation.accept(parameter);
                                  }
                                });
                      })
                  .doOnError(fatal);
            }
          });
    }
  }
}
