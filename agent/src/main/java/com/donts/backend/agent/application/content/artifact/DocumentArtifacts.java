package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 先持久PREPARING，再事务外渲染/上传，最后fencing发布，恢复沿用原上传操作键。
 */
@Component
@RequiredArgsConstructor
public class DocumentArtifacts {
  /**
   * 固定协议字面量。
   */
  private static final String FIELD_TYPE = "type";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_ATTRS = "attrs";

  /**
   * 权威作品及预算账本。
   */
  private final DocumentArtifactStore store;

  /**
   * 可信目标/会话/租约边界。
   */
  private final TaskStore tasks;

  /**
   * 格式解析，HTML不执行。
   */
  private final ArtifactSources sources;

  /**
   * 固定隔离渲染器。
   */
  private final ArtifactRenderer renderer;

  /**
   * 同操作幂等不可变资源。
   */
  private final org.springframework.beans.factory.ObjectProvider<AssetUploadApi> upload;

  /** 与文章候选共用当前目标的六次修复预算。 */
  private final com.donts.backend.agent.application.content.port.DocumentCandidateStore repairs;

  public DocumentArtifact prepare(ExecutionLease lease, String call, ArtifactCommand command) {
    String hash = hash(JsonUtils.toCanonicalJson(command));
    DocumentArtifact started = tasks.fenced(lease, () -> begin(lease, call, command, hash));
    DocumentArtifact work = started;
    if (work.state() != ArtifactState.PREPARING) {
      return work;
    }
    DocumentArtifact finished;
    try {
      ValidatedSource source =
          sources.validate(command.kind(), command.source(), command.externalResources());
      AssetUploadApi uploader = upload.getIfAvailable();
      if (uploader == null) {
        throw problem("DEPENDENCY_UNAVAILABLE", "私有资产服务未启用，作品不能发布READY。");
      }
      List<RenderedPage> rendered =
          command.kind() == ArtifactKind.HTML ? List.of() : renderer.render(command.kind(), source);
      if (command.kind() != ArtifactKind.HTML
          && rendered.size()
              != (command.kind() == ArtifactKind.MERMAID ? 1 : source.pages().size())) {
        throw problem("RENDER_CONTENT_FAILED", "未取得全部页面，不能发布部分作品。");
      }
      byte[] bytes = source.source().getBytes(StandardCharsets.UTF_8);
      work = started.toBuilder().uploadStarted(true).build();
      DocumentArtifact uploading = work;
      tasks.fenced(
          lease,
          () -> {
            store.save(uploading);
            return true;
          });
      String suffix =
          switch (command.kind()) {
            case HTML -> "html";
            case DRAWIO -> "drawio";
            case MERMAID -> "mmd";
          };
      String mime = command.kind() == ArtifactKind.HTML ? "text/html" : "text/plain";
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
                "预览.png",
                "image/png",
                page.png());
        pages.add(new ArtifactPage(page.name(), png.id(), page.width(), page.height()));
        total += page.png().length;
      }
      if (total > work.reservedBytes()) {
        throw problem("ARTIFACT_BUDGET_EXHAUSTED", "作品实际字节超过已保留预算。");
      }
      Map<String, Object> node = node(command, asset, pages);
      finished =
          work.toBuilder()
              .state(ArtifactState.READY)
              .sourceAssetId(asset.id())
              .sourceHash(hash(source.source()))
              .pages(pages)
              .node(node)
              .warnings(source.warnings())
              .issues(List.of())
              .reservedBytes(total)
              .build();
    } catch (ArtifactUploadPending pending) {
      finished =
          work.toBuilder()
              .issues(
                  List.of(
                      new com.donts.backend.knowledge.api.draft.DraftIssue(
                          "UPLOAD_RESULT_UNVERIFIED",
                          "/artifactId",
                          "上传尚未核实；使用新调用、原artifactId/expectedVersion与相同源码重试，不得新建作品或声称已保存。",
                          null,
                          Map.of("expectedVersion", work.version()))))
              .build();
    } catch (ArtifactSourceException invalid) {
      String code = invalid.getIssue().code();
      boolean environment =
          (code.equals("RENDERER_UNAVAILABLE") || code.equals("DEPENDENCY_UNAVAILABLE"))
              || code.equals("TEMPORARY_BUSY")
              || code.equals("RENDER_TIMEOUT");
      finished =
          work.toBuilder()
              .state(
                  environment
                      ? ArtifactState.UNAVAILABLE
                      : (work.version() >= 3
                              || work.issues().stream()
                                  .anyMatch(previous -> previous.code().equals(code)))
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

  private static AssetApi.AssetView upload(
      AssetUploadApi uploader,
      String owner,
      String operation,
      String filename,
      String mime,
      byte[] bytes) {
    try {
      return uploader.uploadOnce(owner, operation, filename, mime, bytes);
    } catch (java.util.concurrent.CancellationException cancelled) {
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

  private DocumentArtifact begin(
      ExecutionLease lease, String call, ArtifactCommand command, String hash) {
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
    DocumentArtifact recovery = recover(lease, call, command, hash, old);
    if (recovery != null) {
      return recovery;
    }
    validatePrevious(old, command);
    long reserve = reservation(command);
    store.reserve(lease, reserve, old != null);
    if (old != null) {
      repairs.reserveRepair(lease);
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

  private static void validatePrevious(DocumentArtifact old, ArtifactCommand command) {
    if (old != null
        && (command.expectedVersion() == null
            || command.expectedVersion() != old.version()
            || old.state() == ArtifactState.BOUND
            || old.state() == ArtifactState.STOPPED
            || old.state() == ArtifactState.UNAVAILABLE
            || old.state() == ArtifactState.PREPARING
            || old.version() >= 3
            || old.kind() != command.kind())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (old == null && command.expectedVersion() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private DocumentArtifact recover(
      ExecutionLease lease,
      String call,
      ArtifactCommand command,
      String hash,
      DocumentArtifact old) {
    if (old != null
        && command.expectedVersion() != null
        && command.expectedVersion() == old.version()
        && Objects.equals(old.requestHash(), requestHash(command))) {
      if (old.callHashes().size() >= 8) {
        throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      }
      if (old.state() == ArtifactState.READY) {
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

  private static String requestHash(ArtifactCommand command) {
    ArtifactCommand logical = command.toBuilder().artifactId(null).expectedVersion(null).build();
    return hash(JsonUtils.toCanonicalJson(logical));
  }

  private static long reservation(ArtifactCommand command) {
    return (command.source() == null ? 0 : command.source().getBytes(StandardCharsets.UTF_8).length)
        + (command.kind() == ArtifactKind.HTML ? 0 : 20 * 1024 * 1024);
  }

  public DocumentArtifact inspect(ExecutionLease lease, String id) {
    return tasks.fenced(
        lease,
        () -> store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND)));
  }

  public void requireSettled(ExecutionLease lease) {
    tasks.fenced(
        lease,
        () -> {
          if (store.list(lease).stream()
              .anyMatch(
                  a -> a.state() != ArtifactState.READY && a.state() != ArtifactState.BOUND)) {
            throw new com.donts.backend.agent.application.content.dto.CandidatePendingException();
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

  private static String key(DocumentArtifact artifact, String part) {
    return UUID.nameUUIDFromBytes(
            (artifact.id() + ":" + artifact.version() + ":" + part)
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

  private static ArtifactSourceException problem(String code, String message) {
    return new ArtifactSourceException(
        new com.donts.backend.knowledge.api.draft.DraftIssue(
            code, "/source", message, null, Map.of()));
  }

  private static Map<String, Object> node(
      ArtifactCommand command, AssetApi.AssetView source, List<ArtifactPage> pages) {
    String title = command.title() == null ? "作品" : command.title();
    Map<String, Object> attrs = new LinkedHashMap<>();
    if (command.kind() == ArtifactKind.MERMAID) {
      attrs.put("language", "mermaid");
      return Map.of(
          FIELD_TYPE,
          "codeBlock",
          FIELD_ATTRS,
          attrs,
          "content",
          List.of(Map.of(FIELD_TYPE, "text", "text", command.source())));
    }
    attrs.put("title", title);
    if (command.kind() == ArtifactKind.DRAWIO) {
      attrs.put("sourceAssetId", source.id());
      attrs.put("previewAssetId", pages.getFirst().assetId());
      return Map.of(FIELD_TYPE, "diagram", FIELD_ATTRS, attrs);
    }
    attrs.put("assetId", source.id());
    attrs.put("filename", source.fileName());
    attrs.put("mimeType", "text/html");
    attrs.put("size", source.size());
    attrs.put("height", 480);
    attrs.put("caption", null);
    attrs.put("externalResources", command.externalResources());
    return Map.of(FIELD_TYPE, "htmlEmbed", FIELD_ATTRS, attrs);
  }
}
