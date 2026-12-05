package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.content.artifact.port.ActiveRenderSession;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import lombok.RequiredArgsConstructor;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 解析文档正文中的原生图表/HTML 嵌入标记、内联 drawio/html 代码块及工作区图片引用：
 * 优先经 {@link WorkspaceOutputStore} 零沙箱直读已发布产物，未发布时再安全回退沙箱读取并幂等上传为永久私有附件。
 */
@Component
@RequiredArgsConstructor
public class DocumentMediaResolver {
  /** 单张位图上传字节上限（6 MiB）。 */
  private static final int MAX_IMAGE_BYTES = 6 * 1024 * 1024;

  /** 允许的 DrawIO 源码 MIME 集合。 */
  private static final Set<String> DRAWIO_SOURCE_MIMES =
      Set.of(
          MediaType.TEXT_PLAIN_VALUE,
          MediaType.APPLICATION_XML_VALUE,
          MediaType.TEXT_XML_VALUE,
          "application/vnd.jgraph.mxfile");

  /** 工作区已发布产物存储（零沙箱直读 outputs/ 图片与 Markdown）。 */
  private final WorkspaceOutputStore workspaceOutputs;

  /** 作品源码格式校验器（DrawIO/HTML）。 */
  private final ArtifactSources artifactSources;

  /** E2B 固定离线图表渲染器。 */
  private final ArtifactRenderer artifactRenderer;

  /** 私有附件元数据与读取 API。 */
  private final ObjectProvider<AssetApi> assets;

  /** 私有附件幂等上传 API。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 校验并构造 {@code ![alt](dontskb-diagram:src:prev)} 对应的原生 diagram 节点。 */
  EditorNode buildDiagramMarkerNode(
      String ownerId,
      String operationId,
      int index,
      String alt,
      String sourceAssetId,
      String previewAssetId) {
    AssetApi assetApi = requireAssetApi();
    String srcId = requireUuid(sourceAssetId, "dontskb-diagram sourceAssetId 必须是合法 UUID。");
    String prevId = requireUuid(previewAssetId, "dontskb-diagram previewAssetId 必须是合法 UUID。");
    AssetApi.AssetView sourceView = requireOwnedAsset(assetApi, ownerId, srcId);
    AssetApi.AssetView previewView = requireOwnedAsset(assetApi, ownerId, prevId);
    if (!isDrawioSourceMime(sourceView.contentType())) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ASSET,
          "dontskb-diagram 源码资产 MIME 类型非法：" + sourceView.contentType());
    }
    if (previewView.contentType() == null || !previewView.contentType().startsWith("image/")) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ASSET,
          "dontskb-diagram 预览资产必须为图片 MIME：" + previewView.contentType());
    }
    return createDiagramNode(
        deterministicBlockId(operationId, "diagram", index),
        StringUtils.defaultIfBlank(StringUtils.stripToNull(alt), "架构图"),
        sourceView.id(),
        previewView.id());
  }

  /** 校验并构造 {@code ![alt](dontskb-html:assetId)} 对应的原生 htmlEmbed 节点。 */
  EditorNode buildHtmlMarkerNode(
      String ownerId,
      String operationId,
      int index,
      String alt,
      String assetId,
      boolean externalResources) {
    AssetApi assetApi = requireAssetApi();
    String htmlId = requireUuid(assetId, "dontskb-html assetId 必须是合法 UUID。");
    AssetApi.AssetView htmlView = requireOwnedAsset(assetApi, ownerId, htmlId);
    if (!MediaType.TEXT_HTML_VALUE.equalsIgnoreCase(htmlView.contentType())) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ASSET,
          "dontskb-html 资产必须为 text/html：" + htmlView.contentType());
    }
    return createHtmlEmbedNode(
        deterministicBlockId(operationId, "html", index),
        htmlView,
        StringUtils.defaultIfBlank(StringUtils.stripToNull(alt), htmlView.fileName()),
        externalResources);
  }

  /** 校验、离线渲染并上传内联 {@code ```drawio} 代码块为原生 diagram 节点。 */
  EditorNode compileInlineDrawio(
      RunLease lease, String operationId, int index, String source, SandboxFiles sandbox) {
    ValidatedSource validated;
    try {
      validated = artifactSources.validate(ArtifactKind.DRAWIO, source, false);
    } catch (ArtifactSourceException invalid) {
      throw AuthoringRejection.fromArtifactIssue(invalid);
    }
    if (!artifactRenderer.isConfigured(lease)) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_E2B_NOT_CONFIGURED,
          "当前账号未配置 E2B 渲染环境，无法编译内联 drawio 代码块；请先配置 E2B 或改用 Mermaid/文本描述。");
    }
    AssetUploadApi uploader = requireUploadApi();
    ActiveRenderSession activeSession = sandbox == null ? null : sandbox.activeRenderSession();
    RenderOutcome outcome;
    try {
      outcome =
          artifactRenderer.renderOutcome(lease, ArtifactKind.DRAWIO, validated, activeSession);
    } catch (ArtifactSourceException failed) {
      throw AuthoringRejection.fromArtifactIssue(failed);
    }
    if (outcome.pages().isEmpty()) {
      throw AuthoringRejection.of("render_content_failed", "DrawIO 离线渲染未产出预览页。");
    }
    RenderedPage first = outcome.pages().getFirst();
    byte[] srcBytes = validated.source().getBytes(StandardCharsets.UTF_8);
    AssetApi.AssetView srcAsset =
        uploader.uploadOnce(
            lease.ownerId(),
            deterministicUuid(lease, operationId, "drawio-src-" + index),
            "diagram.drawio",
            MediaType.TEXT_PLAIN_VALUE,
            srcBytes);
    AssetApi.AssetView prevAsset =
        uploader.uploadOnce(
            lease.ownerId(),
            deterministicUuid(lease, operationId, "drawio-prev-" + index),
            "diagram-preview.png",
            MediaType.IMAGE_PNG_VALUE,
            first.png());
    String title = StringUtils.defaultIfBlank(StringUtils.stripToNull(first.name()), "架构图");
    return createDiagramNode(
        deterministicBlockId(operationId, "drawio", index), title, srcAsset.id(), prevAsset.id());
  }

  /** 校验、离线渲染并上传内联 {@code ```html} 代码块为原生 htmlEmbed 节点。 */
  EditorNode compileInlineHtml(
      RunLease lease,
      String operationId,
      int index,
      String source,
      SandboxFiles sandbox,
      Set<String> warnings) {
    ValidatedSource validated;
    try {
      validated = artifactSources.validate(ArtifactKind.HTML, source, false);
    } catch (ArtifactSourceException invalid) {
      throw AuthoringRejection.fromArtifactIssue(invalid);
    }
    if (!artifactRenderer.isConfigured(lease)) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_E2B_NOT_CONFIGURED,
          "当前账号未配置 E2B 渲染环境，无法编译内联 html 嵌入块；请先配置 E2B 后再试。");
    }
    AssetUploadApi uploader = requireUploadApi();
    ActiveRenderSession activeSession = sandbox == null ? null : sandbox.activeRenderSession();
    RenderOutcome outcome;
    try {
      outcome = artifactRenderer.renderOutcome(lease, ArtifactKind.HTML, validated, activeSession);
    } catch (ArtifactSourceException failed) {
      throw AuthoringRejection.fromArtifactIssue(failed);
    }
    if (outcome.externalBlocked()) {
      warnings.add("html_external_resources_blocked");
    }
    byte[] htmlBytes = validated.source().getBytes(StandardCharsets.UTF_8);
    AssetApi.AssetView htmlAsset =
        uploader.uploadOnce(
            lease.ownerId(),
            deterministicUuid(lease, operationId, "html-src-" + index),
            "embed.html",
            MediaType.TEXT_HTML_VALUE,
            htmlBytes);
    return createHtmlEmbedNode(
        deterministicBlockId(operationId, "html-inline", index), htmlAsset, "HTML 嵌入", false);
  }

  /** 解析独立行 {@code ![alt](outputs/...)} 图片：先查已发布产物（零沙箱），再回退沙箱上传。 */
  EditorNode resolveWorkspaceImageNode(
      RunLease lease,
      String operationId,
      int index,
      String alt,
      String rawPath,
      SandboxFiles sandbox) {
    String relativePath = normalizeWorkspaceRelativePath(rawPath);
    if (relativePath == null) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_INVALID_ARGUMENT, "非法沙箱图片路径：" + rawPath);
    }
    Optional<WorkspaceOutputView> published = findPublishedOutput(lease, relativePath);
    if (published.isPresent()
        && published.get().assetId() != null
        && !published.get().assetId().isBlank()) {
      AssetApi assetApi = requireAssetApi();
      AssetApi.AssetView asset =
          requireOwnedAsset(assetApi, lease.ownerId(), published.get().assetId());
      if (asset.contentType() == null || !asset.contentType().startsWith("image/")) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ASSET, "目标产物不是合法图片：" + relativePath);
      }
      return createAssetImageNode(
          deterministicBlockId(operationId, "img", index),
          asset,
          StringUtils.defaultIfBlank(StringUtils.stripToNull(alt), asset.fileName()));
    }
    if (sandbox == null) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "未找到已发布图片产物且当前任务无活跃沙箱：" + relativePath);
    }
    byte[] bytes = readSandboxBytes(sandbox, relativePath, MAX_IMAGE_BYTES);
    String mime = detectSafeRasterMime(bytes);
    AssetUploadApi uploader = requireUploadApi();
    String fileName = FilenameUtils.getName(relativePath);
    AssetApi.AssetView uploaded =
        uploader.uploadOnce(
            lease.ownerId(),
            deterministicUuid(lease, operationId, "img-upload:" + relativePath),
            fileName,
            mime,
            bytes);
    return createAssetImageNode(
        deterministicBlockId(operationId, "img", index),
        uploaded,
        StringUtils.defaultIfBlank(StringUtils.stripToNull(alt), fileName));
  }

  /** 优先从已发布产物零沙箱读取 UTF-8 文本文件，未发布时再从沙箱下载。 */
  String readWorkspaceText(RunLease lease, String rawPath, SandboxFiles sandbox, int maxBytes) {
    String normalized = normalizeWorkspaceRelativePath(rawPath);
    if (normalized == null) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "非法 sandboxPath：" + rawPath);
    }
    Optional<WorkspaceOutputView> published = findPublishedOutput(lease, normalized);
    if (published.isPresent()
        && published.get().assetId() != null
        && !published.get().assetId().isBlank()) {
      AssetApi assetApi = assets == null ? null : assets.getIfAvailable();
      if (assetApi != null) {
        byte[] bytes = assetApi.read(lease.ownerId(), published.get().assetId()).bytes();
        if (bytes.length > maxBytes) {
          throw AuthoringRejection.of(
              AuthoringRejection.CODE_PAYLOAD_TOO_LARGE, "Markdown 文件超过 512 KiB 上限。");
        }
        return new String(bytes, StandardCharsets.UTF_8);
      }
    }
    if (sandbox == null) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "当前任务未启用沙箱，无法读取 sandboxPath。");
    }
    byte[] bytes = readSandboxBytes(sandbox, normalized, maxBytes);
    return new String(bytes, StandardCharsets.UTF_8);
  }

  private Optional<WorkspaceOutputView> findPublishedOutput(RunLease lease, String relativePath) {
    if (workspaceOutputs == null) {
      return Optional.empty();
    }
    return workspaceOutputs.findByPath(
        lease.ownerId(), lease.taskId(), lease.goalRevision(), relativePath);
  }

  private byte[] readSandboxBytes(SandboxFiles sandbox, String relativePath, int maxBytes) {
    try {
      byte[] bytes = sandbox.downloadFile(relativePath);
      if (bytes == null || bytes.length == 0) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ARGUMENT, "沙箱文件为空或不存在：" + relativePath);
      }
      if (bytes.length > maxBytes) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_PAYLOAD_TOO_LARGE, "沙箱文件超过大小上限：" + relativePath);
      }
      return bytes;
    } catch (AuthoringRejection rejection) {
      throw rejection;
    } catch (SandboxFailure failure) {
      if (SandboxFailureCode.findByCode(failure.getCode())
          .filter(SandboxFailureCode::isFatal)
          .isPresent()) {
        sandbox.recordFatal(failure);
        throw failure;
      }
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "无法读取沙箱文件：" + relativePath);
    } catch (BusinessException business) {
      throw business;
    } catch (Exception failed) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "无法读取沙箱文件：" + relativePath);
    }
  }

  private AssetApi requireAssetApi() {
    AssetApi api = assets == null ? null : assets.getIfAvailable();
    if (api == null) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_DEPENDENCY_UNAVAILABLE, "私有附件服务不可用。");
    }
    return api;
  }

  private AssetUploadApi requireUploadApi() {
    AssetUploadApi api = uploads == null ? null : uploads.getIfAvailable();
    if (api == null) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_DEPENDENCY_UNAVAILABLE, "私有附件上传服务不可用。");
    }
    return api;
  }

  private static AssetApi.AssetView requireOwnedAsset(
      AssetApi assetApi, String ownerId, String assetId) {
    try {
      AssetApi.AssetView view = assetApi.get(ownerId, assetId);
      if (view == null) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ASSET, "附件不存在或不属于当前账号：" + assetId);
      }
      return view;
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND
          || failure.getCode() == ErrorCode.INVALID_INPUT) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ASSET, "附件不存在或不属于当前账号：" + assetId);
      }
      throw failure;
    }
  }

  private static EditorNode createDiagramNode(
      String blockId, String title, String sourceAssetId, String previewAssetId) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put(TiptapAttributes.BLOCK_ID, blockId);
    attrs.put(TiptapAttributes.TITLE, title);
    attrs.put(TiptapAttributes.SOURCE_ASSET_ID, sourceAssetId);
    attrs.put(TiptapAttributes.PREVIEW_ASSET_ID, previewAssetId);
    return TiptapNodes.node(EditorNodeType.DIAGRAM, attrs, null, null, null);
  }

  private static EditorNode createHtmlEmbedNode(
      String blockId, AssetApi.AssetView asset, String title, boolean externalResources) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put(TiptapAttributes.BLOCK_ID, blockId);
    attrs.put(TiptapAttributes.ASSET_ID, asset.id());
    attrs.put(TiptapAttributes.FILENAME, asset.fileName());
    attrs.put(TiptapAttributes.MIME_TYPE, MediaType.TEXT_HTML_VALUE);
    attrs.put(TiptapAttributes.SIZE, asset.size());
    attrs.put(TiptapAttributes.TITLE, title);
    attrs.put(TiptapAttributes.HEIGHT, 480);
    attrs.put(TiptapAttributes.CAPTION, null);
    attrs.put(TiptapAttributes.EXTERNAL_RESOURCES, externalResources);
    return TiptapNodes.node(EditorNodeType.HTML_EMBED, attrs, null, null, null);
  }

  private static EditorNode createAssetImageNode(
      String blockId, AssetApi.AssetView asset, String alt) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put(TiptapAttributes.BLOCK_ID, blockId);
    attrs.put(TiptapAttributes.ASSET_ID, asset.id());
    attrs.put(TiptapAttributes.FILENAME, asset.fileName());
    attrs.put(TiptapAttributes.MIME_TYPE, asset.contentType());
    attrs.put(TiptapAttributes.SIZE, asset.size());
    attrs.put(TiptapAttributes.ALT, alt);
    return TiptapNodes.node(EditorNodeType.ASSET_IMAGE, attrs, null, null, null);
  }

  private static String detectSafeRasterMime(byte[] bytes) {
    try (ImageInputStream stream =
        ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
      if (!readers.hasNext()) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ARGUMENT, "仅支持合法的 PNG/JPEG/GIF/WEBP 图片文件。");
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(stream);
        String fmt =
            reader.getFormatName() == null ? "" : reader.getFormatName().toLowerCase(Locale.ROOT);
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if (width < 1
            || height < 1
            || width > 4096
            || height > 4096
            || (long) width * height > 16_000_000L) {
          throw AuthoringRejection.of(
              AuthoringRejection.CODE_INVALID_ARGUMENT, "图片像素超出允许上限（<=4096px、<=16M 像素）。");
        }
        return switch (fmt) {
          case "png" -> MediaType.IMAGE_PNG_VALUE;
          case "jpeg", "jpg" -> MediaType.IMAGE_JPEG_VALUE;
          case "gif" -> MediaType.IMAGE_GIF_VALUE;
          case "webp" -> "image/webp";
          default ->
              throw AuthoringRejection.of(
                  AuthoringRejection.CODE_INVALID_ARGUMENT, "不支持的图片格式：" + fmt);
        };
      } finally {
        reader.dispose();
      }
    } catch (AuthoringRejection rejection) {
      throw rejection;
    } catch (IOException | RuntimeException unreadable) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_INVALID_ARGUMENT, "无法解码沙箱图片文件。");
    }
  }

  private static String requireUuid(String raw, String message) {
    try {
      return UuidStrings.require(raw == null ? null : raw.strip());
    } catch (BusinessException invalid) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_INVALID_ASSET, message);
    }
  }

  private static boolean isDrawioSourceMime(String mime) {
    return mime != null
        && (DRAWIO_SOURCE_MIMES.contains(mime.toLowerCase(Locale.ROOT))
            || mime.toLowerCase(Locale.ROOT).startsWith("text/"));
  }

  private static String normalizeWorkspaceRelativePath(String rawPath) {
    if (rawPath == null || rawPath.isBlank()) {
      return null;
    }
    String normalized = rawPath.strip().replace('\\', '/');
    if (normalized.startsWith(SandboxFiles.WORKSPACE_ROOT + "/")) {
      normalized = normalized.substring(SandboxFiles.WORKSPACE_ROOT.length() + 1);
    }
    while (normalized.startsWith("./")) {
      normalized = normalized.substring(2);
    }
    if (normalized.startsWith("/") || normalized.isEmpty()) {
      return null;
    }
    for (String seg : normalized.split("/")) {
      if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
        return null;
      }
    }
    return normalized;
  }

  private static String deterministicUuid(
      RunLease lease, String operationId, String discriminator) {
    String seed =
        lease.ownerId()
            + ":"
            + lease.taskId()
            + ":"
            + lease.goalRevision()
            + ":"
            + operationId
            + ":"
            + discriminator;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }

  private static String deterministicBlockId(String operationId, String kind, int index) {
    return UUID.nameUUIDFromBytes(
            (operationId + ":" + kind + ":" + index).getBytes(StandardCharsets.UTF_8))
        .toString();
  }
}
