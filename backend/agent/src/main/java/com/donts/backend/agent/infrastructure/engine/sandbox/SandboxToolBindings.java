package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.EDIT_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.EXECUTE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.READ_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.WRITE_FILE;

import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.opentelemetry.context.Context;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.AccessLevel;
import lombok.Builder;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Mono;
import reactor.core.publisher.SynchronousSink;

/**
 * 包装沙箱核心文件系统工具（{@code read_file}/{@code write_file}/{@code edit_file}/{@code execute}）：
 * 提供只读目录保护、{@code read_file} 图片缩放与 16 KiB 有界截断、{@code execute} 头 4 KiB + 尾 12 KiB 截断、
 * 技能路径兜底懒挂载（防并行调用竞态并忽略穿越路径）及单工具真实耗时 OTel 属性埋点。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SandboxToolBindings {
  /**
   * JSON Schema 属性字段名。
   */
  private static final String FIELD_PROPERTIES = "properties";

  /**
   * 命令超时字段名。
   */
  private static final String FIELD_TIMEOUT = "timeout";

  /**
   * JSON Schema 描述字段名。
   */
  private static final String FIELD_DESCRIPTION = "description";

  /**
   * 单工具真实执行毫秒耗时 OTel 属性名。
   */
  public static final String ATTR_ACTUAL_DURATION_MS = AgentTracer.ATTR_TOOL_ACTUAL_DURATION_MS;

  /**
   * execute 工具补充说明。
   */
  private static final String EXECUTE_EXTRA_DESC =
      "\n使用 Shell 命令（如 ls/find/rg/grep）直接浏览与检索工作区。沙箱无宿主凭据，联网取决于本次授权。"
          + "预装 /opt/dontskb-python（含 Python Playwright）、Node Playwright+Chromium"
          + "（PLAYWRIGHT_BROWSERS_PATH=/ms-playwright、NODE_PATH=/opt/dontskb-render/node_modules）、"
          + "fonts-noto-cjk、jq、poppler-utils、zip。超时默认 60 秒，上限 180 秒。";

  /**
   * read_file 工具补充说明。
   */
  private static final String READ_FILE_EXTRA_DESC =
      "\n读取图片文件（PNG/JPEG/WebP/GIF）会自动缩放至 ≤1280px、≤150KB 并直接返回给视觉模型检查；"
          + "超长文本按 16 KiB UTF-8 边界分页截断。";

  /**
   * 沙箱工具绑定装配配置。
   *
   * @param sandbox 按需沙箱门面（用于图片读取与路径兜底挂载，可为空）
   * @param frozenSkills 任务冻结技能列表（仅列表内含附带文件的技能可触发路径兜底挂载）
   * @param beforeSandboxIo 执行前静默材料同步等钩子（仅对 execute/read_file 触发，不对 write/edit 触发 checkpoint）
   * @param fatal 致命异常锁存回调
   * @param checkFatal 返回前致命状态核验回调
   * @param visionSupported 当前模型是否支持视觉图片输入
   */
  @Builder
  public record BindingConfig(
      DemandSandbox sandbox,
      List<FrozenSkill> frozenSkills,
      Consumer<ToolCallParam> beforeSandboxIo,
      Consumer<Throwable> fatal,
      Runnable checkFatal,
      BooleanSupplier visionSupported) {
    public BindingConfig {
      frozenSkills = frozenSkills == null ? List.of() : List.copyOf(frozenSkills);
    }
  }

  public static void bind(Toolkit toolkit) {
    BindingConfig config = BindingConfig.builder().build();
    bind(toolkit, config);
  }

  public static void bind(Toolkit toolkit, Consumer<ToolCallParam> beforeSandboxIo) {
    BindingConfig config = BindingConfig.builder().beforeSandboxIo(beforeSandboxIo).build();
    bind(toolkit, config);
  }

  public static void bind(
      Toolkit toolkit, Consumer<ToolCallParam> beforeSandboxIo, Consumer<Throwable> fatal) {
    BindingConfig config =
        BindingConfig.builder().beforeSandboxIo(beforeSandboxIo).fatal(fatal).build();
    bind(toolkit, config);
  }

  public static void bind(
      Toolkit toolkit,
      Consumer<ToolCallParam> beforeSandboxIo,
      Consumer<Throwable> fatal,
      Runnable checkFatal) {
    BindingConfig config =
        BindingConfig.builder()
            .beforeSandboxIo(beforeSandboxIo)
            .fatal(fatal)
            .checkFatal(checkFatal)
            .build();
    bind(toolkit, config);
  }

  /**
   * 按配置包装工具箱内的 4 个核心沙箱文件系统工具。
   *
   * @param toolkit 目标工具箱
   * @param config 绑定配置
   */
  public static void bind(Toolkit toolkit, BindingConfig config) {
    BindingConfig effective = config == null ? BindingConfig.builder().build() : config;
    Map<String, FrozenSkill> mountableSkills =
        SandboxSkillPathResolver.indexMountableSkills(effective.frozenSkills());
    for (String name : AgentToolNames.SANDBOX_FILESYSTEM_NAMES) {
      AgentTool original = toolkit.getTool(name);
      if (original == null) {
        continue;
      }
      Map<String, Object> schema =
          EXECUTE.getCode().equals(name)
              ? withExecuteTimeoutSchema(original.getParameters())
              : original.getParameters();
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(name)
              .description(describeTool(name, original.getDescription()))
              .inputSchema(schema)
              .readOnly(original.isReadOnly())
              .concurrencySafe(false);
      toolkit.removeTool(name);
      toolkit.registerTool(wrapSandboxTool(name, original, definition, effective, mountableSkills));
    }
  }

  static void ensureReferencedSkillsMounted(
      String toolName,
      Map<String, Object> input,
      DemandSandbox sandbox,
      Map<String, FrozenSkill> mountableSkills) {
    SandboxSkillPathResolver.ensureReferencedSkillsMounted(
        toolName, input, sandbox, mountableSkills);
  }

  static Set<String> extractSafeReferencedSkillNames(String rawText, Set<String> allowedNames) {
    return SandboxSkillPathResolver.extractSafeReferencedSkillNames(rawText, allowedNames);
  }

  private static String describeTool(String name, String originalDescription) {
    String base = StringUtils.defaultString(originalDescription);
    if (EXECUTE.getCode().equals(name)) {
      return base + EXECUTE_EXTRA_DESC;
    }
    if (READ_FILE.getCode().equals(name)) {
      return base + READ_FILE_EXTRA_DESC;
    }
    return base;
  }

  private static ToolBase wrapSandboxTool(
      String name,
      AgentTool original,
      ToolBase.Builder definition,
      BindingConfig config,
      Map<String, FrozenSkill> mountableSkills) {
    boolean mutation = WRITE_FILE.getCode().equals(name) || EDIT_FILE.getCode().equals(name);
    Consumer<ToolCallParam> beforeIo = config.beforeSandboxIo();
    Consumer<Throwable> fatal = Objects.requireNonNullElse(config.fatal(), ignored -> {});
    Runnable fatalCheck = Objects.requireNonNullElse(config.checkFatal(), () -> {});
    BooleanSupplier vision = Objects.requireNonNullElse(config.visionSupported(), () -> true);
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
        return Mono.deferContextual(
                ctxView -> {
                  long startedNanos = System.nanoTime();
                  Context otelContext = AgentTracer.resolveOtelContext(ctxView);
                  if (mutation && SandboxSkillPathResolver.targetsReadOnlyDirectory(parameter)) {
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
                  if (READ_FILE.getCode().equals(name) || EXECUTE.getCode().equals(name)) {
                    SandboxSkillPathResolver.ensureReferencedSkillsMounted(
                        name, parameter.getInput(), config.sandbox(), mountableSkills);
                    if (beforeIo != null) {
                      beforeIo.accept(parameter);
                    }
                  }
                  Mono<ToolResultBlock> execution =
                      executeTool(
                          name, original, parameter, call, config.sandbox(), vision, fatalCheck);
                  String callId =
                      parameter.getToolUseBlock() == null
                          ? null
                          : parameter.getToolUseBlock().getId();
                  return execution.doFinally(
                      ignored -> {
                        long actualMs =
                            Math.max(
                                0L,
                                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
                        AgentTracer.recordToolActualDuration(otelContext, callId, actualMs);
                      });
                })
            .doOnError(fatal);
      }
    };
  }

  private static Mono<ToolResultBlock> executeTool(
      String name,
      AgentTool original,
      ToolCallParam parameter,
      ToolCallParam call,
      DemandSandbox sandbox,
      BooleanSupplier vision,
      Runnable fatalCheck) {
    String readPath =
        READ_FILE.getCode().equals(name)
            ? SandboxSkillPathResolver.extractReadPath(parameter.getInput())
            : null;
    if (readPath != null && sandbox != null && SandboxImageReader.isImagePath(readPath)) {
      return Mono.fromCallable(
          () ->
              SandboxImageReader.readDownscaledImage(
                  parameter, readPath, sandbox, vision, fatalCheck));
    }
    return original
        .callAsync(call)
        .handle(
            (ToolResultBlock result, SynchronousSink<ToolResultBlock> sink) -> {
              fatalCheck.run();
              sink.next(boundOutput(name, result));
            });
  }

  private static ToolResultBlock boundOutput(String name, ToolResultBlock result) {
    if (result == null || CollectionUtils.isEmpty(result.getOutput())) {
      return result;
    }
    boolean isRead = READ_FILE.getCode().equals(name);
    boolean isExec = EXECUTE.getCode().equals(name);
    if (!isRead && !isExec) {
      return result;
    }
    boolean changed = false;
    List<ContentBlock> updated = new ArrayList<>(result.getOutput().size());
    for (ContentBlock block : result.getOutput()) {
      if (block instanceof TextBlock textBlock && textBlock.getText() != null) {
        String originalText = textBlock.getText();
        String bounded =
            isExec ? BoundedToolOutput.commandOutput(originalText) : boundReadText(originalText);
        if (!bounded.equals(originalText)) {
          changed = true;
          TextBlock boundedBlock = TextBlock.builder().text(bounded).build();
          updated.add(boundedBlock);
          continue;
        }
      }
      updated.add(block);
    }
    if (!changed) {
      return result;
    }
    return ToolResultBlock.builder()
        .id(result.getId())
        .name(result.getName())
        .state(result.getState())
        .output(updated)
        .metadata(result.getMetadata())
        .build();
  }

  private static String boundReadText(String text) {
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(text, 0, BoundedToolOutput.MAX_READ_BYTES);
    if (!slice.truncated()) {
      return text;
    }
    return slice.text()
        + "\n[输出已截断：totalChars="
        + slice.totalChars()
        + ", nextOffset="
        + slice.nextOffset()
        + "，请通过 offset/limit 分页读取剩余内容]";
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
    Map<String, Object> updated = new LinkedHashMap<>(Objects.requireNonNullElse(input, Map.of()));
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
