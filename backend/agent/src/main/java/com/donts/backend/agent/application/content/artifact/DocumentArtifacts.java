package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.content.dto.CandidatePendingException;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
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
  /** Tiptap 节点类型字段名。 */
  private static final String FIELD_TYPE = "type";

  /** Tiptap 节点属性字段名。 */
  private static final String FIELD_ATTRS = "attrs";

  /** 源码字段诊断路径指针。 */
  private static final String SOURCE_POINTER = "/source";

  /** 作品引用字段诊断路径指针。 */
  private static final String ARTIFACT_REF_POINTER = "/artifactRef";

  /** 幂等键复合分隔符。 */
  private static final String KEY_DELIMITER = ":";

  /** PNG 扩展名常量。 */
  private static final String EXT_PNG = "png";

  /** 默认单作品自动修复次数上限。 */
  private static final int DEFAULT_CANDIDATE_REPAIRS = 2;

  /** 默认单目标自动修复总次数上限。 */
  private static final int DEFAULT_TARGET_REPAIRS = 6;

  /** 保存作品状态和预算。 */
  private final DocumentArtifactStore store;

  /** 校验任务目标、会话和租约。 */
  private final TaskFence tasks;

  /** 解析作品格式，不执行 HTML。 */
  private final ArtifactSources sources;

  /** 固定隔离渲染器。 */
  private final ArtifactRenderer renderer;

  /** 按操作键幂等上传不可变附件。 */
  private final ObjectProvider<AssetUploadApi> upload;

  /** 与文章候选共用当前目标的修复预算。 */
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
      int maxCandidateRepairs, DocumentArtifact old, ArtifactCommand command) {
    if (old != null
        && (command.expectedVersion() == null
            || command.expectedVersion() != old.version()
            || old.state() == ArtifactState.BOUND
            || old.state() == ArtifactState.STOPPED
            || old.state() == ArtifactState.ABANDONED
            || old.state() == ArtifactState.UNAVAILABLE
            || old.state() == ArtifactState.PREPARING
            || old.version() - 1 >= maxCandidateRepairs
            || old.kind() != command.kind())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (old == null && command.expectedVersion() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String requestHash(ArtifactCommand command) {
    ArtifactCommand logical =
        command.toBuilder().artifactId(null).expectedVersion(null).sourceOrigin(null).build();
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

  /** 计算源码文本的 SHA-256 十六进制摘要。 */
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

  /** 在围栏内按调用标识查询已记录的作品结果，供工具重放复用。 */
  public Optional<DocumentArtifact> recorded(RunLease lease, String call) {
    return tasks.fenced(lease, () -> store.call(lease, call));
  }

  /** 使用默认修复预算准备或修订作品。 */
  public DocumentArtifact prepare(RunLease lease, String call, ArtifactCommand command) {
    return prepare(lease, call, command, null);
  }

  /** 执行两阶段作品准备：围栏内预留 PREPARING -> 事务外校验/渲染/上传 -> 围栏内落终态并释放差额预算。 */
  public DocumentArtifact prepare(
      RunLease lease, String call, ArtifactCommand command, ExecutionLimits limits) {
    int maxCandidateRepairs =
        limits != null ? limits.candidateRepairs() : DEFAULT_CANDIDATE_REPAIRS;
    int maxTargetRepairs = limits != null ? limits.targetRepairs() : DEFAULT_TARGET_REPAIRS;
    String hash = hash(JsonUtils.toCanonicalJson(command));
    // 1. 围栏内登记 PREPARING 状态并预留字节与修复预算；命中幂等重放时直接返回。
    DocumentArtifact started =
        tasks.fenced(
            lease, () -> begin(lease, call, command, hash, maxCandidateRepairs, maxTargetRepairs));
    DocumentArtifact work = started;
    if (work.state() != ArtifactState.PREPARING) {
      return work;
    }
    // 2. 脱离数据库事务执行格式校验、隔离渲染与私有资产幂等上传，避免长耗时 I/O 占用连接。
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
            command.kind() == ArtifactKind.HTML && renderer.supportsHtmlRender(lease);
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
                          ARTIFACT_REF_POINTER,
                          "上传尚未核实；使用新调用、原artifactRef与相同源码重试，不得新建作品或声称已保存。",
                          null,
                          Map.of("expectedVersion", work.version()))))
              .build();
    } catch (ArtifactSourceException invalid) {
      String code = invalid.getIssue().code();
      boolean environment =
          ArtifactIssueCode.findByCode(code).map(ArtifactIssueCode::isEnvironment).orElse(false);
      finished =
          work.toBuilder()
              .state(environment ? ArtifactState.UNAVAILABLE : ArtifactState.INVALID)
              .issues(List.of(invalid.getIssue()))
              .reservedBytes(work.uploadStarted() ? work.reservedBytes() : 0)
              .build();
    }
    // 3. 重新进入租约围栏提交最终作品状态，并返还多预留的字节预算。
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

  private DocumentArtifact markUploading(RunLease lease, DocumentArtifact started) {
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
      RunLease lease, ArtifactCommand command, ValidatedSource source, boolean renderHtml) {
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
      RunLease lease,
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
      RunLease lease,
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
      RunLease lease,
      String call,
      ArtifactCommand command,
      String hash,
      int maxCandidateRepairs,
      int maxTargetRepairs) {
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
    DocumentArtifact recovery = recover(lease, call, command, hash, old, maxTargetRepairs);
    if (recovery != null) {
      return recovery;
    }
    validatePrevious(maxCandidateRepairs, old, command);
    long reserve = reservation(command);
    store.reserve(lease, reserve, old != null, maxTargetRepairs);
    if (old != null) {
      repairs.reserveRepair(lease, maxTargetRepairs);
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
            .sourceOrigin(old == null ? command.sourceOrigin() : old.sourceOrigin())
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
      RunLease lease,
      String call,
      ArtifactCommand command,
      String hash,
      DocumentArtifact old,
      int maxTargetRepairs) {
    if (old != null
        && command.expectedVersion() != null
        && command.expectedVersion() == old.version()
        && Objects.equals(old.requestHash(), requestHash(command))) {
      if (old.callHashes().size() >= 8) {
        throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      }
      if (old.state() == ArtifactState.READY || old.state() == ArtifactState.INVALID) {
        store.alias(lease, old.id(), old.version(), call, hash);
        return old;
      }
      if (old.state() == ArtifactState.PREPARING || old.state() == ArtifactState.UNAVAILABLE) {
        if (old.transientAttempts() >= 2) {
          throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
        }
        long bytes = old.reservedBytes() == 0 ? reservation(command) : old.reservedBytes();
        if (old.reservedBytes() == 0) {
          store.reserve(lease, bytes, false, maxTargetRepairs);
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

  /** 在围栏内按版本引用显式放弃未绑定的作品草稿，记录原因供交付评估审计。 */
  public DocumentArtifact discard(
      RunLease lease, String call, ModelReference reference, String reason) {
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

  /** 在连续无进展修复后将作品标记为 STOPPED，阻止继续消耗修复预算。 */
  public DocumentArtifact stopAfterNoProgress(RunLease lease, String id, int version) {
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
              new DraftIssue("no_progress", SOURCE_POINTER, "连续相同源码和诊断，已停止自动修正。", null, Map.of()));
          DocumentArtifact stopped =
              current.toBuilder().state(ArtifactState.STOPPED).issues(issues).build();
          store.save(stopped);
          return stopped;
        });
  }

  /** 在围栏内查看单件作品的权威状态与诊断详情。 */
  public DocumentArtifact inspect(RunLease lease, String id) {
    return tasks.fenced(
        lease,
        () -> store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND)));
  }

  /** 读取已签发引用的精确版本，用于重放仍有相同调用身份的源码修订。 */
  public DocumentArtifact inspectVersion(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () ->
            store
                .findVersion(lease, id, version)
                .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND)));
  }

  /** 在围栏内列出当前目标修订的全部作品，供交付评估按证据统计。 */
  public List<DocumentArtifact> listForGoal(RunLease lease) {
    return tasks.fenced(lease, () -> store.list(lease));
  }

  /** 校验当前目标下不存在未就绪或未绑定的悬空作品。 */
  public void requireSettled(RunLease lease) {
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

  /** 列出当前目标下处于 READY 状态可供文章候选引用的作品。 */
  public List<DocumentArtifact> ready(RunLease lease) {
    return store.list(lease).stream().filter(a -> a.state() == ArtifactState.READY).toList();
  }

  /** 将已核实作品绑定至指定审批提案。 */
  public void link(RunLease lease, String proposal, List<String> ids) {
    store.link(lease, proposal, ids);
  }

  /** 查询绑定至指定审批提案的作品列表。 */
  public List<DocumentArtifact> proposal(String owner, String proposal) {
    return store.proposal(owner, proposal);
  }
}
