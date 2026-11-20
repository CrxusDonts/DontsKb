package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.content.dto.CandidatePendingException;
import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 先保存 PREPARING 状态，在事务外渲染和上传，再持租约令牌发布；恢复时沿用原上传操作键。
 */
@Component
@RequiredArgsConstructor
public class DocumentArtifacts {
  /**
   * Tiptap 节点类型字段名。
   */
  private static final String FIELD_TYPE = "type";

  /**
   * Tiptap 节点属性字段名。
   */
  private static final String FIELD_ATTRS = "attrs";

  /**
   * 源码字段诊断路径指针。
   */
  private static final String SOURCE_POINTER = "/source";

  /**
   * 作品标识字段诊断路径指针。
   */
  private static final String ARTIFACT_ID_POINTER = "/artifactId";

  /**
   * 幂等键复合分隔符。
   */
  private static final String KEY_DELIMITER = ":";

  /** PNG 扩展名常量。 */
  private static final String EXT_PNG = "png";

  /**
   * 保存作品状态和预算。
   */
  private final DocumentArtifactStore store;

  /**
   * 校验任务目标、会话和租约。
   */
  private final TaskFence tasks;

  /**
   * 解析作品格式，不执行 HTML。
   */
  private final ArtifactSources sources;

  /**
   * 固定隔离渲染器。
   */
  private final ArtifactRenderer renderer;

  /**
   * 按操作键幂等上传不可变附件。
   */
  private final ObjectProvider<AssetUploadApi> upload;

  /**
   * 与文章候选共用当前目标的六次修复预算。
   */
  private final DocumentCandidateStore repairs;

  private static AssetApi.AssetView upload(
      AssetUploadApi uploader,
      String owner,
      String operation,
      String filename,
      String mime,
      byte[] bytes) {
    try {
      return uploader.uploadOnce(owner, operation, filename, mime, bytes);
    } catch (CancellationException cancelled) {
      throw cancelled;
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.UNAUTHENTICATED
          || failure.getCode() == ErrorCode.AGENT_LEASE_LOST
          || failure.getCode() == ErrorCode.AGENT_BUDGET_EXHAUSTED) {
        throw failure;
      }
      throw new ArtifactUploadPending();
    } catch (RuntimeException unknown) {
      throw new ArtifactUploadPending();
    }
  }

  private static void validatePrevious(
      ExecutionLease lease, DocumentArtifact old, ArtifactCommand command, boolean v2) {
    if (old != null
        && (command.expectedVersion() == null
            || command.expectedVersion() != old.version()
            || old.state() == ArtifactState.BOUND
            || old.state() == ArtifactState.STOPPED
            || old.state() == ArtifactState.ABANDONED
            || old.state() == ArtifactState.UNAVAILABLE
            || old.state() == ArtifactState.PREPARING
            || old.version() - 1
                >= (v2 && lease.policy() != null ? lease.policy().limits().candidateRepairs() : 2)
            || old.kind() != command.kind())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (old == null && command.expectedVersion() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String requestHash(ArtifactCommand command) {
    ArtifactCommand logical = command.toBuilder().artifactId(null).expectedVersion(null).build();
    return hash(JsonUtils.toCanonicalJson(logical));
  }

  private static long reservation(ArtifactCommand command) {
    if (command.kind() == ArtifactKind.IMAGE) {
      return command.imageBytes() == null ? 0 : command.imageBytes().length;
    }
    return (command.source() == null ? 0 : command.source().getBytes(StandardCharsets.UTF_8).length)
        + (command.kind() == ArtifactKind.HTML ? 10 * 1024 * 1024 : 20 * 1024 * 1024);
  }

  private static String hashBytes(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static String key(DocumentArtifact artifact, String part) {
    return UUID.nameUUIDFromBytes(
            (artifact.id() + KEY_DELIMITER + artifact.version() + KEY_DELIMITER + part)
                .getBytes(StandardCharsets.UTF_8))
        .toString();
  }

  public static String hash(String source) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(source.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static ArtifactSourceException problem(ArtifactIssueCode code, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code.getCode(), SOURCE_POINTER, message, null, Map.of()));
  }

  private static Map<String, Object> node(
      ArtifactCommand command, AssetApi.AssetView source, List<ArtifactPage> pages) {
    String title = command.title() == null ? "作品" : command.title();
    Map<String, Object> attrs = new LinkedHashMap<>();
    if (command.kind() == ArtifactKind.MERMAID) {
      attrs.put(TiptapAttributes.LANGUAGE, ArtifactKind.MERMAID.getCode());
      String textType = EditorNodeType.TEXT.getCode();
      return Map.of(
          FIELD_TYPE,
          EditorNodeType.CODE_BLOCK.getCode(),
          FIELD_ATTRS,
          attrs,
          "content",
          List.of(Map.of(FIELD_TYPE, textType, textType, command.source())));
    }
    if (command.kind() == ArtifactKind.IMAGE) {
      attrs.put(TiptapAttributes.ASSET_ID, source.id());
      attrs.put(TiptapAttributes.FILENAME, source.fileName());
      attrs.put(TiptapAttributes.MIME_TYPE, source.contentType());
      attrs.put(TiptapAttributes.SIZE, source.size());
      attrs.put(TiptapAttributes.ALT, command.alt() != null ? command.alt() : title);
      return Map.of(FIELD_TYPE, EditorNodeType.ASSET_IMAGE.getCode(), FIELD_ATTRS, attrs);
    }
    attrs.put(TiptapAttributes.TITLE, title);
    if (command.kind() == ArtifactKind.DRAWIO) {
      attrs.put(TiptapAttributes.SOURCE_ASSET_ID, source.id());
      attrs.put(TiptapAttributes.PREVIEW_ASSET_ID, pages.getFirst().assetId());
      return Map.of(FIELD_TYPE, EditorNodeType.DIAGRAM.getCode(), FIELD_ATTRS, attrs);
    }
    attrs.put(TiptapAttributes.ASSET_ID, source.id());
    attrs.put(TiptapAttributes.FILENAME, source.fileName());
    attrs.put(TiptapAttributes.MIME_TYPE, MediaType.TEXT_HTML_VALUE);
    attrs.put(TiptapAttributes.SIZE, source.size());
    attrs.put(TiptapAttributes.HEIGHT, 480);
    attrs.put(TiptapAttributes.CAPTION, null);
    attrs.put(TiptapAttributes.EXTERNAL_RESOURCES, command.externalResources());
    return Map.of(FIELD_TYPE, EditorNodeType.HTML_EMBED.getCode(), FIELD_ATTRS, attrs);
  }

  public DocumentArtifact prepare(ExecutionLease lease, String call, ArtifactCommand command) {
    return prepare(lease, call, command, false);
  }

  public Optional<DocumentArtifact> recordedV2(ExecutionLease lease, String call) {
    return tasks.fenced(lease, () -> store.call(lease, call));
  }

  public DocumentArtifact prepareV2(ExecutionLease lease, String call, ArtifactCommand command) {
    return prepare(lease, call, command, true);
  }

  private DocumentArtifact prepare(
      ExecutionLease lease, String call, ArtifactCommand command, boolean v2) {
    String hash = hash(JsonUtils.toCanonicalJson(command));
    DocumentArtifact started = tasks.fenced(lease, () -> begin(lease, call, command, hash, v2));
    DocumentArtifact work = started;
    if (work.state() != ArtifactState.PREPARING) {
      return work;
    }
    DocumentArtifact finished;
    try {
      AssetUploadApi uploader = upload.getIfAvailable();
      if (uploader == null) {
        throw problem(ArtifactIssueCode.DEPENDENCY_UNAVAILABLE, "私有资产服务未启用，作品不能发布READY。");
      }
      if (command.kind() == ArtifactKind.IMAGE) {
        ValidatedImage checked = validateImageBytes(command.imageBytes());
        work = markUploading(lease, started);
        finished = finishImageUpload(lease, work, command, checked, uploader);
      } else {
        ValidatedSource source =
            sources.validate(command.kind(), command.source(), command.externalResources());
        boolean renderHtml =
            v2 && command.kind() == ArtifactKind.HTML && renderer.supportsHtmlRender(lease);
        List<RenderedPage> rendered = renderArtifactPages(lease, command, source, renderHtml);
        work = markUploading(lease, started);
        finished = finishSourceUpload(lease, work, command, source, rendered, renderHtml, uploader);
      }
    } catch (ArtifactUploadPending pending) {
      finished =
          work.toBuilder()
              .issues(
                  List.of(
                      new DraftIssue(
                          ArtifactIssueCode.UPLOAD_RESULT_UNVERIFIED.getCode(),
                          ARTIFACT_ID_POINTER,
                          "上传尚未核实；使用新调用、原artifactId/expectedVersion与相同源码重试，不得新建作品或声称已保存。",
                          null,
                          Map.of("expectedVersion", work.version()))))
              .build();
    } catch (ArtifactSourceException invalid) {
      String code = invalid.getIssue().code();
      boolean environment =
          ArtifactIssueCode.findByCode(code).map(ArtifactIssueCode::isEnvironment).orElse(false);
      finished =
          work.toBuilder()
              .state(
                  environment
                      ? ArtifactState.UNAVAILABLE
                      : (!v2
                              && (work.version() >= 3
                                  || work.issues().stream()
                                      .anyMatch(previous -> previous.code().equals(code))))
                          ? ArtifactState.STOPPED
                          : ArtifactState.INVALID)
              .issues(List.of(invalid.getIssue()))
              .reservedBytes(work.uploadStarted() ? work.reservedBytes() : 0)
              .build();
    }
    DocumentArtifact result = finished;
    long held = work.reservedBytes();
    return tasks.fenced(
        lease,
        () -> {
          store.save(result);
          store.release(lease, held - result.reservedBytes());
          return result;
        });
  }

  private DocumentArtifact markUploading(ExecutionLease lease, DocumentArtifact started) {
    DocumentArtifact uploading = started.toBuilder().uploadStarted(true).build();
    tasks.fenced(
        lease,
        () -> {
          store.save(uploading);
          return true;
        });
    return uploading;
  }

  private List<RenderedPage> renderArtifactPages(
      ExecutionLease lease, ArtifactCommand command, ValidatedSource source, boolean renderHtml) {
    if (command.kind() == ArtifactKind.HTML && !renderHtml) {
      return List.of();
    }
    List<RenderedPage> rendered = renderer.render(lease, command.kind(), source);
    int expected = command.kind() == ArtifactKind.DRAWIO ? source.pages().size() : 1;
    if (rendered.size() != expected) {
      throw problem(ArtifactIssueCode.RENDER_CONTENT_FAILED, "未取得全部页面，不能发布部分作品。");
    }
    return rendered;
  }

  private DocumentArtifact finishSourceUpload(
      ExecutionLease lease,
      DocumentArtifact work,
      ArtifactCommand command,
      ValidatedSource source,
      List<RenderedPage> rendered,
      boolean renderHtml,
      AssetUploadApi uploader) {
    byte[] bytes = source.source().getBytes(StandardCharsets.UTF_8);
    String suffix =
        switch (command.kind()) {
          case HTML -> "html";
          case DRAWIO -> "drawio";
          case MERMAID -> "mmd";
          case IMAGE -> EXT_PNG;
        };
    String mime =
        command.kind() == ArtifactKind.HTML
            ? MediaType.TEXT_HTML_VALUE
            : MediaType.TEXT_PLAIN_VALUE;
    AssetApi.AssetView asset =
        upload(uploader, lease.ownerId(), key(work, "source"), "作品." + suffix, mime, bytes);
    List<ArtifactPage> pages = new ArrayList<>();
    long total = bytes.length;
    int index = 0;
    for (RenderedPage page : rendered) {
      tasks.fenced(lease, () -> true);
      AssetApi.AssetView png =
          upload(
              uploader,
              lease.ownerId(),
              key(work, "page-" + index++),
              "预览." + EXT_PNG,
              MediaType.IMAGE_PNG_VALUE,
              page.png());
      pages.add(new ArtifactPage(page.name(), png.id(), page.width(), page.height()));
      total += page.png().length;
    }
    if (total > work.reservedBytes()) {
      throw problem(ArtifactIssueCode.ARTIFACT_BUDGET_EXHAUSTED, "作品实际字节超过已保留预算。");
    }
    List<com.donts.backend.knowledge.api.edit.MarkdownWarning> warnings =
        renderHtml
            ? source.warnings().stream()
                .filter(w -> !HtmlWarningCode.HTML_STRUCTURE_ONLY.getCode().equals(w.code()))
                .toList()
            : source.warnings();
    Map<String, Object> node = node(command, asset, pages);
    return work.toBuilder()
        .state(ArtifactState.READY)
        .sourceAssetId(asset.id())
        .sourceHash(hash(source.source()))
        .pages(pages)
        .node(node)
        .warnings(warnings)
        .issues(List.of())
        .reservedBytes(total)
        .build();
  }

  private ValidatedImage validateImageBytes(byte[] bytes) {
    if (bytes == null || bytes.length == 0) {
      throw problem(ArtifactIssueCode.SOURCE_ENCODING_INVALID, "图片字节不能为空。");
    }
    if (bytes.length > 6 * 1024 * 1024) {
      throw problem(ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED, "图片超过 6 MiB 限制。");
    }
    return inspectImage(bytes);
  }

  private DocumentArtifact finishImageUpload(
      ExecutionLease lease,
      DocumentArtifact uploading,
      ArtifactCommand command,
      ValidatedImage checked,
      AssetUploadApi uploader) {
    byte[] bytes = command.imageBytes();
    String safeFileName =
        command.fileName() != null && !command.fileName().isBlank()
            ? command.fileName()
            : "image." + checked.extension();
    AssetApi.AssetView asset =
        upload(
            uploader,
            lease.ownerId(),
            key(uploading, "source"),
            safeFileName,
            checked.mime(),
            bytes);
    String pageName =
        command.title() != null && !command.title().isBlank() ? command.title() : safeFileName;
    List<ArtifactPage> pages =
        List.of(new ArtifactPage(pageName, asset.id(), checked.width(), checked.height()));
    Map<String, Object> node = node(command, asset, pages);
    return uploading.toBuilder()
        .state(ArtifactState.READY)
        .sourceAssetId(asset.id())
        .sourceHash(hashBytes(bytes))
        .pages(pages)
        .node(node)
        .warnings(List.of())
        .issues(List.of())
        .reservedBytes(bytes.length)
        .build();
  }

  private static ValidatedImage inspectImage(byte[] bytes) {
    try (ImageInputStream stream =
        ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
      if (!readers.hasNext()) {
        throw new IOException("Unsupported image format");
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(stream);
        String format =
            reader.getFormatName() == null ? "" : reader.getFormatName().toLowerCase(Locale.ROOT);
        String mime;
        String ext;
        switch (format) {
          case EXT_PNG -> {
            mime = MediaType.IMAGE_PNG_VALUE;
            ext = EXT_PNG;
          }
          case "jpeg", "jpg" -> {
            mime = MediaType.IMAGE_JPEG_VALUE;
            ext = "jpg";
          }
          case "gif" -> {
            mime = MediaType.IMAGE_GIF_VALUE;
            ext = "gif";
          }
          case "webp" -> {
            mime = "image/webp";
            ext = "webp";
          }
          default -> throw new IOException("Unsupported image format: " + format);
        }
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if (width < 1
            || height < 1
            || width > 4096
            || height > 4096
            || (long) width * height > 16_000_000L) {
          throw new IOException("Image dimensions out of bounds");
        }
        if (reader.read(0) == null) {
          throw new IOException("Unreadable image");
        }
        return new ValidatedImage(mime, ext, width, height);
      } finally {
        reader.dispose();
      }
    } catch (IOException | RuntimeException invalid) {
      throw problem(
          ArtifactIssueCode.RENDER_CONTENT_FAILED,
          "仅支持合法且有界的 PNG/JPEG/WEBP/GIF 位图（<=4096px、<=16M像素）。");
    }
  }

  /**
   * 经真实字节解码校验的位图元数据。
   *
   * @param mime 真实图片媒体类型
   * @param extension 规范扩展名
   * @param width 实测像素宽度
   * @param height 实测像素高度
   */
  private record ValidatedImage(String mime, String extension, int width, int height) {}

  private DocumentArtifact begin(
      ExecutionLease lease, String call, ArtifactCommand command, String hash, boolean v2) {
    Optional<DocumentArtifact> replay = store.call(lease, call);
    if (replay.isPresent()) {
      DocumentArtifact found = replay.get();
      if (!Objects.equals(found.callHashes().get(call), hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      if (found.state() == ArtifactState.PREPARING
          && (found.fencing() != lease.fencing() || !found.runId().equals(lease.runId()))) {
        DocumentArtifact resumed =
            found.toBuilder().runId(lease.runId()).fencing(lease.fencing()).build();
        store.save(resumed);
        return resumed;
      }
      return found;
    }
    DocumentArtifact old =
        command.artifactId() == null
            ? null
            : store
                .find(lease, command.artifactId())
                .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    DocumentArtifact recovery = recover(lease, call, command, hash, old, v2);
    if (recovery != null) {
      return recovery;
    }
    validatePrevious(lease, old, command, v2);
    long reserve = reservation(command);
    int targetLimit = v2 && lease.policy() != null ? lease.policy().limits().targetRepairs() : 6;
    if (v2) {
      store.reserveV2(lease, reserve, old != null, targetLimit);
    } else {
      store.reserve(lease, reserve, old != null);
    }
    if (old != null) {
      if (v2) {
        repairs.reserveRepair(lease, targetLimit);
      } else {
        repairs.reserveRepair(lease);
      }
    }
    DocumentArtifact work =
        DocumentArtifact.builder()
            .id(old == null ? UUID.randomUUID().toString() : old.id())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .version(old == null ? 1 : old.version() + 1)
            .callId(call)
            .inputHash(hash)
            .requestHash(requestHash(command))
            .runId(lease.runId())
            .fencing(lease.fencing())
            .kind(command.kind())
            .issues(
                old != null && Objects.equals(old.requestHash(), requestHash(command))
                    ? old.issues()
                    : List.of())
            .state(ArtifactState.PREPARING)
            .reservedBytes(reserve)
            .rendererVersion("mermaid-11.17.2/drawio-26.2.2/playwright-1.62.0")
            .build();
    store.save(work);
    return work;
  }

  private DocumentArtifact recover(
      ExecutionLease lease,
      String call,
      ArtifactCommand command,
      String hash,
      DocumentArtifact old,
      boolean v2) {
    if (old != null
        && command.expectedVersion() != null
        && command.expectedVersion() == old.version()
        && Objects.equals(old.requestHash(), requestHash(command))) {
      if (old.callHashes().size() >= 8) {
        throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      }
      if (old.state() == ArtifactState.READY || v2 && old.state() == ArtifactState.INVALID) {
        store.alias(lease, old.id(), old.version(), call, hash);
        return old;
      }
      if (old.state() == ArtifactState.PREPARING || old.state() == ArtifactState.UNAVAILABLE) {
        if (old.transientAttempts() >= 2) {
          throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
        }
        long bytes = old.reservedBytes() == 0 ? reservation(command) : old.reservedBytes();
        if (old.reservedBytes() == 0) {
          store.reserve(lease, bytes, false);
        }
        Map<String, String> calls = new LinkedHashMap<>(old.callHashes());
        calls.put(call, hash);
        DocumentArtifact resumed =
            old.toBuilder()
                .state(ArtifactState.PREPARING)
                .runId(lease.runId())
                .fencing(lease.fencing())
                .reservedBytes(bytes)
                .callHashes(calls)
                .transientAttempts(old.transientAttempts() + 1)
                .issues(List.of())
                .build();
        store.save(resumed);
        return resumed;
      }
    }
    return null;
  }

  public DocumentArtifact discard(
      ExecutionLease lease, String call, ModelReference reference, String reason) {
    return tasks.fenced(
        lease,
        () -> {
          if (!Objects.equals(reference.ownerId(), lease.ownerId())
              || !Objects.equals(reference.taskId(), lease.taskId())
              || reference.goalRevision() != lease.goalRevision()
              || !"artifact".equals(reference.kind())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          if (reason == null || reason.isBlank() || reason.length() > 1000) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          String fingerprint =
              hash(JsonUtils.toCanonicalJson(List.of("discard", reference.ref(), reason)));
          Optional<DocumentArtifact> replay = store.call(lease, call);
          if (replay.isPresent()) {
            if (!Objects.equals(replay.get().callHashes().get(call), fingerprint)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            return replay.get();
          }
          DocumentArtifact current =
              store
                  .find(lease, reference.objectId())
                  .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
          String digest = current.sourceHash() == null ? current.inputHash() : current.sourceHash();
          if (current.version() != reference.version()
              || !Objects.equals(digest, reference.digest())
              || current.state() == ArtifactState.BOUND
              || current.state() == ArtifactState.ABANDONED
              || current.state() == ArtifactState.PREPARING
              || current.state() == ArtifactState.UNAVAILABLE
                  && (current.uploadStarted() || current.reservedBytes() > 0)
              || store.unresolvedBinding(lease, current.id(), current.version())) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          Map<String, String> calls = new LinkedHashMap<>(current.callHashes());
          calls.put(call, fingerprint);
          DocumentArtifact abandoned =
              current.toBuilder()
                  .state(ArtifactState.ABANDONED)
                  .abandonReason(reason)
                  .callHashes(calls)
                  .build();
          store.save(abandoned);
          return abandoned;
        });
  }

  public DocumentArtifact stopAfterNoProgress(ExecutionLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentArtifact current =
              store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
          if (current.version() != version
              || current.state() != ArtifactState.INVALID
                  && current.state() != ArtifactState.STOPPED) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          if (current.state() == ArtifactState.STOPPED) {
            return current;
          }
          List<DraftIssue> issues = new ArrayList<>(current.issues());
          issues.add(
              new DraftIssue("no_progress", "/source", "连续相同源码和诊断，已停止自动修正。", null, Map.of()));
          DocumentArtifact stopped =
              current.toBuilder().state(ArtifactState.STOPPED).issues(issues).build();
          store.save(stopped);
          return stopped;
        });
  }

  public DocumentArtifact inspect(ExecutionLease lease, String id) {
    return tasks.fenced(
        lease,
        () -> store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND)));
  }

  public CandidateSettlement settlement(ExecutionLease lease) {
    return tasks.fenced(
        lease,
        () -> {
          List<DocumentArtifact> current = store.list(lease);
          boolean hasBoundArtifact =
              current.stream().anyMatch(value -> value.state() == ArtifactState.BOUND);
          if (current.stream()
              .anyMatch(
                  value ->
                      value.state() == ArtifactState.STOPPED
                          || (value.state() == ArtifactState.ABANDONED && !hasBoundArtifact)
                          || value.state() == ArtifactState.UNAVAILABLE
                          || value.state() == ArtifactState.PREPARING)) {
            return new CandidateSettlement("incomplete", "作品未完成或仍有待核实操作。");
          }
          if (current.stream().anyMatch(value -> value.state() == ArtifactState.INVALID)) {
            return new CandidateSettlement("needs_correction", "作品仍需修正。");
          }
          if (current.stream().anyMatch(value -> value.state() == ArtifactState.READY)) {
            return new CandidateSettlement("needs_approval", "作品尚未绑定已批准的文章。");
          }
          return new CandidateSettlement("clear", null);
        });
  }

  public void requireSettled(ExecutionLease lease) {
    tasks.fenced(
        lease,
        () -> {
          if (store.list(lease).stream()
              .anyMatch(
                  a -> a.state() != ArtifactState.READY && a.state() != ArtifactState.BOUND)) {
            throw new CandidatePendingException();
          }
          return true;
        });
  }

  public List<DocumentArtifact> ready(ExecutionLease lease) {
    return store.list(lease).stream().filter(a -> a.state() == ArtifactState.READY).toList();
  }

  public void link(ExecutionLease lease, String proposal, List<String> ids) {
    store.link(lease, proposal, ids);
  }

  public List<DocumentArtifact> proposal(String owner, String proposal) {
    return store.proposal(owner, proposal);
  }
}
