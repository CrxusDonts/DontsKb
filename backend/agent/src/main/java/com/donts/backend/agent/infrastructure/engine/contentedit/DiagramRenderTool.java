package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 统一的图表与 HTML 离线渲染自检工具（{@code render_diagram}，仅在账号配置 E2B 时挂载）：
 * 优先复用活跃任务沙箱；Mermaid 仅渲染视觉自检不上传永久资产，DrawIO 上传源码+预览双永久资产，
 * HTML 上传永久 {@code text/html} 资产并透传外链拦截与控制台错误；所有内联预览图统一经 {@link ImageDownscaler} 压缩。
 */
@Component
@RequiredArgsConstructor
public class DiagramRenderTool {
  /** 单次内联返回的最大预览页数。 */
  private static final int MAX_INLINE_PREVIEW_PAGES = 4;

  /** 沙箱读取图源最大字节数（2 MiB）。 */
  private static final int MAX_SANDBOX_SOURCE_BYTES = 2 * 1024 * 1024;

  /** 协议字段常量：图表类型。 */
  private static final String FIELD_KIND = "kind";

  /** 协议字段常量：源码文本。 */
  private static final String FIELD_SOURCE = "source";

  /** 协议字段常量：沙箱文件路径。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /** 协议字段常量：图表标题。 */
  private static final String FIELD_TITLE = "title";

  /** 协议字段常量：HTML 外部资源声明开关。 */
  private static final String FIELD_EXTERNAL_RESOURCES = "externalResources";

  /** 协议字段常量：执行结果状态。 */
  private static final String FIELD_STATUS = "status";

  /** 源码格式校验器。 */
  private final ArtifactSources sources;

  /** E2B 固定离线渲染器。 */
  private final ArtifactRenderer renderer;

  /** 私有附件幂等上传入口。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 运行租约围栏。 */
  private final TaskFence fence;

  /** 阻塞 I/O 有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /**
   * 装配 {@code render_diagram} 工具箱。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃检查回调
   * @param sandbox 可选活跃沙箱句柄（用于热复用和读取 sandboxPath）
   * @param visionSupported 当前会话模型是否支持图片输入
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(
      RunLease lease,
      BooleanSupplier active,
      SandboxFiles sandbox,
      BooleanSupplier visionSupported) {
    Toolkit toolkit = new Toolkit();
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(
        FIELD_KIND,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of("mermaid", "drawio", "html")), "图表/嵌入类型"));
    properties.put(FIELD_SOURCE, ToolSchemas.described(ToolSchemas.string(), "完整源码文本"));
    if (sandbox != null) {
      properties.put(
          FIELD_SANDBOX_PATH,
          ToolSchemas.described(ToolSchemas.string(), "可选：从沙箱工作区文件读取源码（与 source 二选一）"));
    }
    properties.put(
        FIELD_TITLE, ToolSchemas.described(ToolSchemas.stringRange(1, 200), "可选标题（用于生成嵌入语法）"));
    properties.put(
        FIELD_EXTERNAL_RESOURCES,
        ToolSchemas.described(ToolSchemas.bool(), "仅 html：是否声明需要加载外部资源（默认 false）"));
    ToolBase.Builder def =
        ToolBase.builder()
            .name(AgentToolNames.RENDER_DIAGRAM)
            .description(
                "离线渲染 mermaid/drawio/html 并返回高清压缩预览图供视觉自检；drawio/html 同时上传永久资产并返回可直接写入文章的 dontskb-diagram/dontskb-html 嵌入语法。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(properties, List.of(FIELD_KIND)));
    toolkit.registerTool(
        new ToolBase(def) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> executeRender(lease, active, sandbox, visionSupported, param))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock executeRender(
      RunLease lease,
      BooleanSupplier active,
      SandboxFiles sandbox,
      BooleanSupplier visionSupported,
      ToolCallParam param) {
    authorize(lease, active);
    String callId = param.getToolUseBlock().getId();
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    String rawKind = optionalString(input, FIELD_KIND);
    ArtifactKind kind =
        ArtifactKind.findByCode(rawKind).filter(k -> k != ArtifactKind.IMAGE).orElse(null);
    if (kind == null) {
      return errorResult(callId, "invalid_argument", "kind 仅支持 mermaid / drawio / html。", Map.of());
    }
    String sourceText;
    try {
      sourceText = resolveSource(input, sandbox);
    } catch (IllegalArgumentException invalid) {
      return errorResult(callId, "invalid_argument", invalid.getMessage(), Map.of());
    }
    boolean externalResources = Boolean.TRUE.equals(input.get(FIELD_EXTERNAL_RESOURCES));
    String safeTitle =
        StringUtils.defaultIfBlank(
            StringUtils.stripToNull(optionalString(input, FIELD_TITLE)), defaultTitle(kind));

    ValidatedSource validated;
    RenderOutcome outcome;
    try {
      validated = sources.validate(kind, sourceText, externalResources);
      ActiveRenderSession activeSession = sandbox == null ? null : sandbox.activeRenderSession();
      outcome = renderer.renderOutcome(lease, kind, validated, activeSession);
    } catch (ArtifactSourceException failed) {
      DraftIssue issue = failed.getIssue();
      Map<String, Object> details = new LinkedHashMap<>();
      if (StringUtils.isNotBlank(issue.path())) {
        details.put("path", issue.path());
      }
      if (!CollectionUtils.isEmpty(issue.expected())) {
        details.putAll(issue.expected());
      }
      return errorResult(callId, issue.code(), issue.message(), details);
    }

    authorize(lease, active);
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put(FIELD_STATUS, "ok");
    payload.put(FIELD_KIND, kind.getCode());
    payload.put("pageCount", outcome.pages().size());
    payload.put("externalBlocked", outcome.externalBlocked());
    payload.put("errors", outcome.errors());

    ToolResultBlock uploadError =
        attachPermanentAssets(
            lease, callId, kind, validated, outcome, safeTitle, externalResources, payload);
    if (uploadError != null) {
      return uploadError;
    }

    boolean attachImages = visionSupported == null || visionSupported.getAsBoolean();
    List<Map<String, Object>> pageSummaries = new ArrayList<>();
    List<ContentBlock> imageBlocks = new ArrayList<>();
    int limit = Math.min(outcome.pages().size(), MAX_INLINE_PREVIEW_PAGES);
    for (int i = 0; i < limit; i++) {
      RenderedPage page = outcome.pages().get(i);
      ImageDownscaler.ScaledImage scaled =
          ImageDownscaler.downscale(page.png(), MediaType.IMAGE_PNG_VALUE);
      pageSummaries.add(
          Map.of(
              "name",
              page.name() == null ? "page-" + (i + 1) : page.name(),
              "width",
              scaled.width(),
              "height",
              scaled.height(),
              "mediaType",
              scaled.mediaType(),
              "bytes",
              scaled.bytes().length));
      if (attachImages) {
        Base64Source base64 =
            new Base64Source(
                scaled.mediaType(), Base64.getEncoder().encodeToString(scaled.bytes()));
        imageBlocks.add(new ImageBlock(base64));
      }
    }
    payload.put("pages", pageSummaries);

    List<ContentBlock> output = new ArrayList<>();
    TextBlock summaryBlock = TextBlock.builder().text(JsonUtils.toJson(payload)).build();
    output.add(summaryBlock);
    output.addAll(imageBlocks);
    return ToolResultBlock.of(output)
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(callId, AgentToolNames.RENDER_DIAGRAM);
  }

  private ToolResultBlock attachPermanentAssets(
      RunLease lease,
      String callId,
      ArtifactKind kind,
      ValidatedSource validated,
      RenderOutcome outcome,
      String safeTitle,
      boolean externalResources,
      Map<String, Object> payload) {
    if (kind == ArtifactKind.DRAWIO) {
      AssetUploadApi uploader = uploads == null ? null : uploads.getIfAvailable();
      if (uploader == null) {
        return errorResult(callId, "dependency_unavailable", "私有附件上传服务未启用。", Map.of());
      }
      if (outcome.pages().isEmpty()) {
        return errorResult(callId, "render_content_failed", "DrawIO 渲染未返回任何预览页。", Map.of());
      }
      AssetApi.AssetView sourceAsset =
          uploader.uploadOnce(
              lease.ownerId(),
              deterministicUuid(lease, callId, "drawio-source"),
              "diagram.drawio",
              MediaType.TEXT_PLAIN_VALUE,
              validated.source().getBytes(StandardCharsets.UTF_8));
      AssetApi.AssetView previewAsset =
          uploader.uploadOnce(
              lease.ownerId(),
              deterministicUuid(lease, callId, "drawio-preview"),
              "diagram-preview.png",
              MediaType.IMAGE_PNG_VALUE,
              outcome.pages().getFirst().png());
      payload.put("sourceAssetId", sourceAsset.id());
      payload.put("previewAssetId", previewAsset.id());
      payload.put(
          "embedSyntax",
          "!["
              + safeTitle
              + "](dontskb-diagram:"
              + sourceAsset.id()
              + ":"
              + previewAsset.id()
              + ")");
      return null;
    }
    if (kind == ArtifactKind.HTML) {
      AssetUploadApi uploader = uploads == null ? null : uploads.getIfAvailable();
      if (uploader == null) {
        return errorResult(callId, "dependency_unavailable", "私有附件上传服务未启用。", Map.of());
      }
      AssetApi.AssetView htmlAsset =
          uploader.uploadOnce(
              lease.ownerId(),
              deterministicUuid(lease, callId, "html-source"),
              "embed.html",
              MediaType.TEXT_HTML_VALUE,
              validated.source().getBytes(StandardCharsets.UTF_8));
      payload.put("assetId", htmlAsset.id());
      payload.put(FIELD_EXTERNAL_RESOURCES, externalResources);
      payload.put(
          "embedSyntax",
          "!["
              + safeTitle
              + "](dontskb-html:"
              + htmlAsset.id()
              + "?externalResources="
              + externalResources
              + ")");
    }
    return null;
  }

  private String resolveSource(Map<String, Object> input, SandboxFiles sandbox) {
    String source = optionalString(input, FIELD_SOURCE);
    String sandboxPath = optionalString(input, FIELD_SANDBOX_PATH);
    boolean hasSource = StringUtils.isNotBlank(source);
    boolean hasPath = StringUtils.isNotBlank(sandboxPath);
    if (hasSource == hasPath) {
      throw new IllegalArgumentException("source 与 sandboxPath 必须恰好提供一项。");
    }
    if (hasSource) {
      return source;
    }
    if (sandbox == null) {
      throw new IllegalArgumentException("当前任务未启用沙箱，无法读取 sandboxPath。");
    }
    try {
      byte[] bytes = sandbox.downloadFile(sandboxPath.strip());
      if (bytes == null || bytes.length == 0 || bytes.length > MAX_SANDBOX_SOURCE_BYTES) {
        throw new IllegalArgumentException("沙箱文件为空或超过 2 MiB 上限。");
      }
      return new String(bytes, StandardCharsets.UTF_8);
    } catch (IllegalArgumentException invalid) {
      throw invalid;
    } catch (Exception failed) {
      throw new IllegalArgumentException("无法读取沙箱图源文件：" + sandboxPath);
    }
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    fence.fenced(lease, () -> true);
  }

  private static ToolResultBlock errorResult(
      String callId, String code, String message, Map<String, Object> details) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put(FIELD_STATUS, "error");
    body.put("code", code);
    body.put("message", message);
    if (!CollectionUtils.isEmpty(details)) {
      body.put("details", details);
    }
    return ToolResultBlock.text(JsonUtils.toJson(body))
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, AgentToolNames.RENDER_DIAGRAM);
  }

  private static String defaultTitle(ArtifactKind kind) {
    return switch (kind) {
      case DRAWIO -> "架构图";
      case HTML -> "交互页面";
      default -> "图表";
    };
  }

  private static String optionalString(Map<String, Object> map, String key) {
    Object val = map.get(key);
    return val instanceof String text ? text : null;
  }

  private static String deterministicUuid(RunLease lease, String callId, String suffix) {
    String seed =
        lease.ownerId()
            + ":"
            + lease.taskId()
            + ":"
            + lease.goalRevision()
            + ":"
            + callId
            + ":"
            + suffix;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }
}
