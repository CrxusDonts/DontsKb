package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.EDIT_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.EXECUTE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.READ_FILE;
import static com.donts.backend.agent.infrastructure.engine.AgentTool.WRITE_FILE;

import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.sandbox.dto.RasterImage;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.opentelemetry.api.trace.Span;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.Builder;
import reactor.core.publisher.Mono;
import reactor.core.publisher.SynchronousSink;

/**
 * 包装沙箱核心文件系统工具（{@code read_file}/{@code write_file}/{@code edit_file}/{@code execute}）：
 * 提供只读目录保护、{@code read_file} 图片缩放与 16 KiB 有界截断、{@code execute} 头 4 KiB + 尾 12 KiB 截断、
 * 技能路径兜底懒挂载（防并行调用竞态并忽略穿越路径）及单工具真实耗时 OTel 属性埋点。
 */
public final class SandboxToolBindings {
  /** JSON Schema 属性字段名。 */
  private static final String FIELD_PROPERTIES = "properties";

  /** 命令超时字段名。 */
  private static final String FIELD_TIMEOUT = "timeout";

  /** JSON Schema 描述字段名。 */
  private static final String FIELD_DESCRIPTION = "description";

  /** 文件路径字段名。 */
  private static final String FIELD_PATH = "path";

  /** 单工具真实执行毫秒耗时 OTel 属性名。 */
  public static final String ATTR_ACTUAL_DURATION_MS = AgentTracer.ATTR_TOOL_ACTUAL_DURATION_MS;

  /** 图片文件最大字节数（6 MiB）。 */
  private static final int MAX_IMAGE_BYTES = 6 * 1024 * 1024;

  /** 匹配命令或路径参数中引用的沙箱技能目录段。 */
  private static final Pattern SKILL_PATH_PATTERN =
      Pattern.compile("/home/user/workspace/skills/([^\\s\"'`;|&<>]+)");

  /** 合法技能名模式（拒绝前导点与路径分隔符）。 */
  private static final Pattern SAFE_SKILL_NAME = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._-]*");

  /** 支持直接通过 read_file 缩放预览的位图后缀集合。 */
  private static final Set<String> IMAGE_EXTENSIONS =
      Set.of(".png", ".jpg", ".jpeg", ".webp", ".gif");

  /** 需穿透中止循环的致命沙箱错误编码。 */
  private static final Set<SandboxFailureCode> RETHROWABLE_FAILURES =
      Set.of(
          SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN,
          SandboxFailureCode.SANDBOX_CREATION_UNKNOWN,
          SandboxFailureCode.SANDBOX_CLEANUP_PENDING,
          SandboxFailureCode.SANDBOX_DEADLINE);

  /** execute 工具补充说明。 */
  private static final String EXECUTE_EXTRA_DESC =
      "\n使用 Shell 命令（如 ls/find/rg/grep）直接浏览与检索工作区。沙箱无宿主凭据，联网取决于本次授权。"
          + "预装 /opt/dontskb-python（含 Python Playwright）、Node Playwright+Chromium"
          + "（PLAYWRIGHT_BROWSERS_PATH=/ms-playwright、NODE_PATH=/opt/dontskb-render/node_modules）、"
          + "fonts-noto-cjk、jq、poppler-utils、zip。超时默认 60 秒，上限 180 秒。";

  /** read_file 工具补充说明。 */
  private static final String READ_FILE_EXTRA_DESC =
      "\n读取图片文件（PNG/JPEG/WebP/GIF）会自动缩放至 ≤1280px、≤150KB 并直接返回给视觉模型检查；"
          + "超长文本按 16 KiB UTF-8 边界分页截断。";

  private SandboxToolBindings() {}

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
    Map<String, FrozenSkill> mountableSkills = indexMountableSkills(effective.frozenSkills());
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

  private static String describeTool(String name, String originalDescription) {
    String base = originalDescription == null ? "" : originalDescription;
    if (EXECUTE.getCode().equals(name)) {
      return base + EXECUTE_EXTRA_DESC;
    }
    if (READ_FILE.getCode().equals(name)) {
      return base + READ_FILE_EXTRA_DESC;
    }
    return base;
  }

  private static Map<String, FrozenSkill> indexMountableSkills(List<FrozenSkill> frozenSkills) {
    Map<String, FrozenSkill> map = new LinkedHashMap<>();
    for (FrozenSkill item : frozenSkills) {
      if (item != null && item.hasFiles() && item.name() != null && !item.name().isBlank()) {
        map.put(item.name().strip(), item);
      }
    }
    return Map.copyOf(map);
  }

  private static ToolBase wrapSandboxTool(
      String name,
      AgentTool original,
      ToolBase.Builder definition,
      BindingConfig config,
      Map<String, FrozenSkill> mountableSkills) {
    boolean mutation = WRITE_FILE.getCode().equals(name) || EDIT_FILE.getCode().equals(name);
    Consumer<ToolCallParam> beforeIo = config.beforeSandboxIo();
    Consumer<Throwable> fatal = config.fatal() == null ? ignored -> {} : config.fatal();
    Runnable fatalCheck = config.checkFatal() == null ? () -> {} : config.checkFatal();
    BooleanSupplier vision =
        config.visionSupported() == null ? () -> true : config.visionSupported();
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
        return Mono.defer(
                () -> {
                  long startedNanos = System.nanoTime();
                  Span activeSpan = Span.current();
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
                  if (READ_FILE.getCode().equals(name) || EXECUTE.getCode().equals(name)) {
                    ensureReferencedSkillsMounted(
                        name, parameter.getInput(), config.sandbox(), mountableSkills);
                    if (beforeIo != null) {
                      beforeIo.accept(parameter);
                    }
                  }
                  Mono<ToolResultBlock> execution;
                  String readPath =
                      READ_FILE.getCode().equals(name)
                          ? extractReadPath(parameter.getInput())
                          : null;
                  if (readPath != null && config.sandbox() != null && isImagePath(readPath)) {
                    execution =
                        Mono.fromCallable(
                            () ->
                                readDownscaledImage(
                                    parameter, readPath, config.sandbox(), vision, fatalCheck));
                  } else {
                    execution =
                        original
                            .callAsync(call)
                            .handle(
                                (ToolResultBlock result, SynchronousSink<ToolResultBlock> sink) -> {
                                  fatalCheck.run();
                                  sink.next(boundOutput(name, result));
                                });
                  }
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
                        AgentTracer.recordToolActualDuration(callId, actualMs);
                        if (activeSpan.getSpanContext().isValid()) {
                          activeSpan.setAttribute(ATTR_ACTUAL_DURATION_MS, actualMs);
                        }
                      });
                })
            .doOnError(fatal);
      }
    };
  }

  /**
   * 扫描 {@code execute} 命令与 {@code read_file} 路径中引用的 {@code /home/user/workspace/skills/<name>}；
   * 仅对冻结且含附带文件的合法技能名触发同步补挂，严格忽略路径穿越（如 {@code ..}）与未冻结名称。
   *
   * @param toolName 当前工具名
   * @param input 工具入参
   * @param sandbox 按需沙箱门面
   * @param mountableSkills 冻结且含附带文件的技能索引
   */
  static void ensureReferencedSkillsMounted(
      String toolName,
      Map<String, Object> input,
      DemandSandbox sandbox,
      Map<String, FrozenSkill> mountableSkills) {
    if (sandbox == null || input == null || mountableSkills == null || mountableSkills.isEmpty()) {
      return;
    }
    String rawText =
        EXECUTE.getCode().equals(toolName) ? extractCommand(input) : extractReadPath(input);
    if (rawText == null || rawText.isBlank()) {
      return;
    }
    Set<String> matched = extractSafeReferencedSkillNames(rawText, mountableSkills.keySet());
    for (String skillName : matched) {
      sandbox.ensureSkillMounted(skillName);
    }
  }

  /**
   * 从命令或路径文本中提取受控的沙箱技能名集合，自动过滤含 {@code ..} 越级或不在允许列表中的路径。
   *
   * @param rawText 命令或路径原文
   * @param allowedNames 冻结且允许挂载的技能名集合
   * @return 合法的技能名有序集合
   */
  static Set<String> extractSafeReferencedSkillNames(String rawText, Set<String> allowedNames) {
    if (rawText == null || rawText.isBlank() || allowedNames == null || allowedNames.isEmpty()) {
      return Set.of();
    }
    Set<String> names = new LinkedHashSet<>();
    Matcher matcher = SKILL_PATH_PATTERN.matcher(rawText);
    while (matcher.find()) {
      String tail = matcher.group(1);
      if (tail == null || tail.isEmpty() || containsTraversalSegment(tail)) {
        continue;
      }
      int slash = tail.indexOf('/');
      String candidate = slash < 0 ? tail : tail.substring(0, slash);
      if (SAFE_SKILL_NAME.matcher(candidate).matches() && allowedNames.contains(candidate)) {
        names.add(candidate);
      }
    }
    return Set.copyOf(names);
  }

  private static boolean containsTraversalSegment(String tail) {
    if (tail.contains("\\")) {
      return true;
    }
    String[] segments = tail.split("/");
    for (String segment : segments) {
      if ("..".equals(segment) || ".".equals(segment)) {
        return true;
      }
    }
    return false;
  }

  private static String extractCommand(Map<String, Object> input) {
    Object raw = input.get("command");
    if (raw instanceof String cmd && !cmd.isBlank()) {
      return cmd;
    }
    Object alias = input.get("cmd");
    return alias instanceof String cmd && !cmd.isBlank() ? cmd : null;
  }

  private static String extractReadPath(Map<String, Object> input) {
    if (input == null) {
      return null;
    }
    for (String key : List.of(FIELD_PATH, "file_path", "filePath")) {
      if (input.get(key) instanceof String path && !path.isBlank()) {
        return path.strip();
      }
    }
    return null;
  }

  private static boolean isImagePath(String path) {
    String lower = path.toLowerCase(Locale.ROOT);
    for (String ext : IMAGE_EXTENSIONS) {
      if (lower.endsWith(ext)) {
        return true;
      }
    }
    return false;
  }

  private static ToolResultBlock readDownscaledImage(
      ToolCallParam call,
      String path,
      DemandSandbox sandbox,
      BooleanSupplier visionSupported,
      Runnable fatalCheck)
      throws Exception {
    String callId = call.getToolUseBlock().getId();
    try {
      byte[] rawBytes = sandbox.downloadFile(path);
      fatalCheck.run();
      if (rawBytes == null || rawBytes.length == 0) {
        return imageProblem(callId, "image_empty", "指定的沙箱图片为空或不存在。");
      }
      if (rawBytes.length > MAX_IMAGE_BYTES) {
        return imageProblem(callId, "image_too_large", "沙箱图片超过 6 MiB 大小限制。");
      }
      RasterImage raster = RasterImage.read(rawBytes);
      if (raster == null) {
        return imageProblem(
            callId, "invalid_image", "仅支持合法且有界的 PNG/JPEG/WebP/GIF 图片（<=4096px、<=16M像素）。");
      }
      ImageDownscaler.ScaledImage scaled = downscaleSafely(rawBytes, raster);
      boolean attachImage = visionSupported.getAsBoolean();
      Map<String, Object> metadata = new LinkedHashMap<>();
      metadata.put(FIELD_PATH, path);
      metadata.put("mimeType", scaled.mediaType());
      metadata.put("width", scaled.width());
      metadata.put("height", scaled.height());
      metadata.put("originalWidth", raster.width());
      metadata.put("originalHeight", raster.height());
      metadata.put("byteSize", scaled.bytes().length);
      metadata.put("visionAttached", attachImage);
      List<ContentBlock> blocks = new ArrayList<>();
      TextBlock metaBlock = TextBlock.builder().text(JsonUtils.toJson(metadata)).build();
      blocks.add(metaBlock);
      if (attachImage) {
        Base64Source source =
            new Base64Source(
                scaled.mediaType(), Base64.getEncoder().encodeToString(scaled.bytes()));
        blocks.add(new ImageBlock(source));
      } else {
        TextBlock omitted = TextBlock.builder().text("当前模型未声明支持图片输入，仅返回图片格式、像素尺寸与字节大小元数据。").build();
        blocks.add(omitted);
      }
      return ToolResultBlock.of(blocks)
          .withState(ToolResultState.SUCCESS)
          .withIdAndName(callId, READ_FILE.getCode());
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(RETHROWABLE_FAILURES::contains)
          .isPresent()) {
        throw failed;
      }
      return imageProblem(callId, failed.getCode(), "读取沙箱图片失败，请确认路径后重试。");
    }
  }

  private static ImageDownscaler.ScaledImage downscaleSafely(byte[] rawBytes, RasterImage raster) {
    try {
      return ImageDownscaler.downscale(rawBytes, raster.mime());
    } catch (RuntimeException fallback) {
      return new ImageDownscaler.ScaledImage(
          rawBytes, raster.mime(), raster.width(), raster.height());
    }
  }

  private static ToolResultBlock imageProblem(String callId, String code, String message) {
    String json =
        JsonUtils.toJson(Map.of("status", "needs_correction", "code", code, "message", message));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, READ_FILE.getCode());
  }

  private static ToolResultBlock boundOutput(String name, ToolResultBlock result) {
    if (result == null || result.getOutput() == null || result.getOutput().isEmpty()) {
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

  private static boolean targetsReadOnlyDirectory(ToolCallParam parameter) {
    if (parameter.getInput() == null) {
      return false;
    }
    for (Map.Entry<String, Object> argument : parameter.getInput().entrySet()) {
      if (argument.getKey().toLowerCase(Locale.ROOT).contains(FIELD_PATH)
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
