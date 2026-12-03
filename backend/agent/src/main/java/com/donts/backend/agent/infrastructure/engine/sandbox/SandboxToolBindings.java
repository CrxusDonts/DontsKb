package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.EDIT_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.EXECUTE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.WRITE_FILE;

import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Consumer;
import reactor.core.publisher.Mono;
import reactor.core.publisher.SynchronousSink;

/**
 * 保留框架工具schema和实现，仅增加可信执行标记、默认命令超时对齐、致命异常穿透与只读输入目录保护。
 */
public final class SandboxToolBindings {
  /** JSON Schema 属性字段名。 */
  private static final String FIELD_PROPERTIES = "properties";

  /** 命令超时字段名。 */
  private static final String FIELD_TIMEOUT = "timeout";

  /** JSON Schema 描述字段名。 */
  private static final String FIELD_DESCRIPTION = "description";

  private SandboxToolBindings() {}

  public static void bind(Toolkit toolkit) {
    bind(toolkit, ignored -> {});
  }

  public static void bind(Toolkit toolkit, Consumer<ToolCallParam> beforeMutation) {
    bind(toolkit, beforeMutation, ignored -> {});
  }

  public static void bind(
      Toolkit toolkit, Consumer<ToolCallParam> beforeMutation, Consumer<Throwable> fatal) {
    bind(toolkit, beforeMutation, fatal, () -> {});
  }

  public static void bind(
      Toolkit toolkit,
      Consumer<ToolCallParam> beforeMutation,
      Consumer<Throwable> fatal,
      Runnable checkFatal) {
    Runnable fatalCheck = checkFatal == null ? () -> {} : checkFatal;
    for (String name : AgentToolNames.SANDBOX_FILESYSTEM_NAMES) {
      AgentTool original = toolkit.getTool(name);
      Map<String, Object> schema =
          EXECUTE.getCode().equals(name)
              ? withExecuteTimeoutSchema(original.getParameters())
              : original.getParameters();
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(name)
              .description(
                  name.equals(EXECUTE.getCode())
                      ? original.getDescription()
                          + "\n沙箱无宿主凭据，联网取决于本次授权。预装 /opt/dontskb-python、Playwright+Chromium（NODE_PATH=/opt/dontskb-render/node_modules node）、fonts-noto-cjk、jq、poppler-utils、zip。超时默认 60 秒，上限 180 秒。"
                      : original.getDescription())
              .inputSchema(schema)
              .readOnly(original.isReadOnly())
              .concurrencySafe(false);
      toolkit.removeTool(name);
      toolkit.registerTool(
          wrapSandboxTool(name, original, definition, beforeMutation, fatal, fatalCheck));
    }
  }

  private static ToolBase wrapSandboxTool(
      String name,
      AgentTool original,
      ToolBase.Builder definition,
      Consumer<ToolCallParam> beforeMutation,
      Consumer<Throwable> fatal,
      Runnable fatalCheck) {
    boolean mutation = name.equals(WRITE_FILE.getCode()) || name.equals(EDIT_FILE.getCode());
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
        return Mono.defer(
                () -> {
                  if (mutation && targetsReadOnlyDirectory(parameter)) {
                    return Mono.error(
                        new IllegalArgumentException(
                            SandboxFailureCode.WORKSPACE_READ_ONLY_INPUT.getCode()));
                  }
                  ToolCallParam call;
                  try {
                    call = buildTrustedCallParam(name, mutation, parameter);
                  } catch (IllegalArgumentException invalid) {
                    return Mono.just(
                        ToolResultBlock.error("invalid_tool_arguments: " + invalid.getMessage())
                            .withIdAndName(parameter.getToolUseBlock().getId(), name));
                  }
                  if (EXECUTE.getCode().equals(name)) {
                    beforeMutation.accept(parameter);
                  }
                  return original
                      .callAsync(call)
                      .handle(
                          (ToolResultBlock result, SynchronousSink<ToolResultBlock> sink) -> {
                            fatalCheck.run();
                            if (mutation && succeededOrRunning(result)) {
                              beforeMutation.accept(parameter);
                            }
                            sink.next(result);
                          });
                })
            .doOnError(fatal);
      }
    };
  }

  private static boolean targetsReadOnlyDirectory(ToolCallParam parameter) {
    if (parameter.getInput() == null) {
      return false;
    }
    for (Map.Entry<String, Object> argument : parameter.getInput().entrySet()) {
      if (argument.getKey().toLowerCase(Locale.ROOT).contains("path")
          && argument.getValue() instanceof String path) {
        String relative = WorkspacePaths.relative(path);
        if (relative.equals("inputs")
            || relative.startsWith("inputs/")
            || relative.equals("skills")
            || relative.startsWith("skills/")) {
          return true;
        }
      }
    }
    return false;
  }

  private static ToolCallParam buildTrustedCallParam(
      String name, boolean mutation, ToolCallParam parameter) {
    RuntimeContext.Builder contextBuilder = RuntimeContext.builder(parameter.getRuntimeContext());
    if (EXECUTE.getCode().equals(name)) {
      contextBuilder.put(FencedSandbox.COMMAND, parameter.getToolUseBlock().getId());
    }
    if (mutation) {
      contextBuilder.put(FencedSandbox.MUTATION, true);
    }
    RuntimeContext context = contextBuilder.build();
    ToolCallParam.Builder callBuilder = ToolCallParam.builder(parameter).runtimeContext(context);
    if (EXECUTE.getCode().equals(name)) {
      applyDefaultExecuteTimeout(parameter.getInput(), callBuilder);
    }
    return callBuilder.build();
  }

  private static void applyDefaultExecuteTimeout(
      Map<String, Object> input, ToolCallParam.Builder callBuilder) {
    Map<String, Object> updated = new LinkedHashMap<>(input == null ? Map.of() : input);
    int seconds =
        ToolInputSchema.integer(
            updated,
            FIELD_TIMEOUT,
            FencedSandbox.DEFAULT_COMMAND_TIMEOUT_SECONDS,
            1,
            FencedSandbox.MAX_COMMAND_TIMEOUT_SECONDS);
    updated.put(FIELD_TIMEOUT, seconds);
    callBuilder.input(Collections.unmodifiableMap(updated));
  }

  private static boolean succeededOrRunning(ToolResultBlock result) {
    return !result.isSuspended()
        && (result.getState() == ToolResultState.SUCCESS
            || result.getState() == ToolResultState.RUNNING);
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> withExecuteTimeoutSchema(Map<String, Object> originalSchema) {
    if (originalSchema == null
        || !(originalSchema.get(FIELD_PROPERTIES) instanceof Map<?, ?> props)) {
      return originalSchema;
    }
    if (!(props.get(FIELD_TIMEOUT) instanceof Map<?, ?> timeoutProp)) {
      return originalSchema;
    }
    Map<String, Object> updatedTimeout = new LinkedHashMap<>((Map<String, Object>) timeoutProp);
    updatedTimeout.put("type", "integer");
    updatedTimeout.put("minimum", 1);
    updatedTimeout.put("maximum", FencedSandbox.MAX_COMMAND_TIMEOUT_SECONDS);
    updatedTimeout.put("default", FencedSandbox.DEFAULT_COMMAND_TIMEOUT_SECONDS);
    updatedTimeout.put(
        FIELD_DESCRIPTION,
        "Timeout in seconds (default: "
            + FencedSandbox.DEFAULT_COMMAND_TIMEOUT_SECONDS
            + ", max: "
            + FencedSandbox.MAX_COMMAND_TIMEOUT_SECONDS
            + ")");
    Map<String, Object> updatedProps = new LinkedHashMap<>((Map<String, Object>) props);
    updatedProps.put(FIELD_TIMEOUT, Collections.unmodifiableMap(updatedTimeout));
    Map<String, Object> updatedSchema = new LinkedHashMap<>(originalSchema);
    if (updatedSchema.get("required") instanceof List<?> required) {
      updatedSchema.put(
          "required", required.stream().filter(key -> !FIELD_TIMEOUT.equals(key)).toList());
    }
    updatedSchema.put(FIELD_PROPERTIES, Collections.unmodifiableMap(updatedProps));
    return Collections.unmodifiableMap(updatedSchema);
  }
}
