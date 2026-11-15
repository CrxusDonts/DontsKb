package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskMaterialContext;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureAgentApi.Snapshot;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class KnowledgeMaterials {
  /**
   * 知识模块公开的快照读取与正文呈现入口。
   */
  private final KnowledgeApi knowledge;

  /**
   * 收集模块公开的归属校验与快照读取入口。
   */
  private final CaptureAgentApi captures;

  /**
   * 材料权威正文的完整性校验与 Unicode 分页职责。
   */
  private final MaterialContentReader reader;

  /**
   * 具有持久化租约隔离的任务与材料存储端口。
   */
  private final TaskMaterialContext tasks;

  /**
   * 可选的幂等附件上传入口，用于卸载超过内联预算的正文。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  public MaterialContent freeze(String owner, String documentId) {
    // 1. 按来源通过公开 API 校验归属并读取快照；收集条目保留用户备注。
    if (documentId.startsWith(MaterialView.CAPTURE_PREFIX)) {
      Snapshot c = captures.read(owner, documentId.substring(MaterialView.CAPTURE_PREFIX.length()));
      String text = c.text() + (c.note() == null ? "" : "\n\n用户备注：" + c.note());
      ResearchPolicy.materialBytes(text);
      try {
        byte[] b = text.getBytes(StandardCharsets.UTF_8);
        String materialId = UUID.randomUUID().toString();
        String digest =
            HexFormat.of()
                .formatHex(MessageDigest.getInstance(MaterialContentReader.SHA256).digest(b));
        MaterialView metadata =
            MaterialView.builder()
                .id(materialId)
                .documentId(null)
                .title(c.title())
                .revision(c.revision())
                .sha256(digest)
                .characters(text.length())
                .readCharacters(0)
                .byteSize(b.length)
                .captureId(c.id())
                .build();
        return new MaterialContent(metadata, text, null);
      } catch (NoSuchAlgorithmException error) {
        throw new IllegalStateException(error);
      }
    }
    // 2. 文档渲染为交换正文，校验单份材料预算并冻结版本、字节数与摘要。
    DocumentSnapshot doc = knowledge.readSnapshot(owner, documentId);
    String body = knowledge.renderMarkdown(doc.content()).markdown();
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    ResearchPolicy.materialBytes(body);
    String digest;
    try {
      digest =
          HexFormat.of()
              .formatHex(MessageDigest.getInstance(MaterialContentReader.SHA256).digest(bytes));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
    MaterialView metadata =
        MaterialView.builder()
            .id(UUID.randomUUID().toString())
            .documentId(doc.id())
            .title(doc.title())
            .revision(doc.revision())
            .sha256(digest)
            .characters(body.length())
            .readCharacters(0)
            .byteSize(bytes.length)
            .build();
    return new MaterialContent(metadata, body, null);
  }

  public MaterialContent freeze(ExecutionLease lease, String document) {
    // 1. 优先复用已冻结材料；新材料先取得持久身份，才允许进行外部上传。
    Optional<MaterialContent> existing = tasks.material(lease, document);
    MaterialContent material;
    if (existing.isPresent()) {
      material = existing.get();
    } else {
      MaterialContent frozen = freeze(lease.ownerId(), document);
      material = tasks.saveMaterial(lease, frozen);
    }
    // 2. 超过 16 KiB 的正文按稳定材料 ID 幂等上传，再由存储端复核租约并关联附件。
    if (material.body() != null && material.metadata().byteSize() > 16384) {
      AssetUploadApi api = uploads.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      AssetView stored =
          api.uploadOnce(
              lease.ownerId(),
              material.metadata().id(),
              "agent-material-" + material.metadata().id() + ".md",
              "text/markdown",
              material.body().getBytes(StandardCharsets.UTF_8));
      return tasks.materialBlob(lease, document, stored.id());
    }
    return material;
  }

  public MaterialContent external(
      ExecutionLease lease, String id, String source, String title, String body) {
    ResearchPolicy.materialBytes(body);
    return saveExternal(lease, id, source, title, body);
  }

  /** 只供受控网页提取使用，普通知识与连接材料仍为64KiB。 */
  public MaterialContent webpage(
      ExecutionLease lease, String id, String source, String title, String body) {
    if (!source.startsWith("tavily:extract:") && !source.startsWith("tavily:crawl:")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ResearchPolicy.webMaterialBytes(body);
    return saveExternal(lease, id, source, title, body);
  }

  private MaterialContent saveExternal(
      ExecutionLease lease, String id, String source, String title, String body) {
    // 1. 先保存不可变材料身份，存储端统一检查全任务累计预算。
    try {
      byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
      String digest =
          HexFormat.of()
              .formatHex(MessageDigest.getInstance(MaterialContentReader.SHA256).digest(bytes));
      MaterialView metadata =
          MaterialView.builder()
              .id(id)
              .documentId(null)
              .title(title)
              .revision(1)
              .sha256(digest)
              .characters(body.length())
              .readCharacters(0)
              .byteSize(bytes.length)
              .captureId(null)
              .externalSource(source)
              .build();
      MaterialContent candidate = new MaterialContent(metadata, body, null);
      MaterialContent saved = tasks.saveMaterial(lease, candidate);
      // 2. 大正文使用该材料身份稳定上传；租约关联成功后才记录读取证据。
      if (bytes.length > 16384) {
        AssetUploadApi api = uploads.getIfAvailable();
        if (api == null) {
          throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
        }
        AssetView asset =
            api.uploadOnce(
                lease.ownerId(),
                saved.metadata().id(),
                "agent-mcp-material.txt",
                MediaType.TEXT_PLAIN_VALUE,
                bytes);
        saved = tasks.materialBlob(lease, saved.metadata().sourceId(), asset.id());
      }
      tasks.recordRead(lease, saved.metadata().id(), 0, saved.metadata().characters());
      Optional<MaterialContent> stored = tasks.material(lease, saved.metadata().sourceId());
      return stored.orElseThrow();
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  public String content(String owner, MaterialContent material) {
    return reader.content(owner, material);
  }

  public MaterialPage page(String owner, MaterialContent material, int offset) {
    return reader.page(owner, material, offset);
  }

  public MaterialPage read(ExecutionLease lease, String document, int offset) {
    // 返回经完整性检查的实际分页后，才把此次 UTF-16 区间计入已读证据。
    MaterialContent material = freeze(lease, document);
    MaterialPage page = page(lease.ownerId(), material, offset);
    tasks.recordRead(lease, material.metadata().id(), offset, offset + page.text().length());
    return page;
  }

  public List<MaterialPage> evidence(ExecutionLease lease) {
    // 1. 选择当前任务材料，以已记录阅读长度复核证据预算。
    ConversationSnapshot snapshot = tasks.snapshot(lease.ownerId(), lease.conversationId());
    TaskView task =
        snapshot.tasks().stream()
            .filter(t -> t.id().equals(lease.taskId()))
            .findFirst()
            .orElseThrow();
    if (task.materials().stream().mapToInt(MaterialView::readCharacters).sum() > 48000) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 2. 按已记录阅读终点选择页起点，沿用材料分页边界重读权威内容。
    ArrayList<MaterialPage> evidence = new ArrayList<MaterialPage>();
    for (MaterialView metadata : task.materials()) {
      MaterialContent material = tasks.readMaterial(lease.ownerId(), lease.taskId(), metadata.id());
      int offset = 0;
      while (offset < metadata.readCharacters()) {
        MaterialPage page = page(lease.ownerId(), material, offset);
        evidence.add(page);
        offset += page.text().length();
      }
    }
    return List.copyOf(evidence);
  }
}
