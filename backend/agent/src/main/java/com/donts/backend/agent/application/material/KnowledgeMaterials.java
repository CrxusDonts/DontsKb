package com.donts.backend.agent.application.material;

import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowAdmission;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureAgentApi.Snapshot;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/**
 * 知识文档、收集卡片与外部来源材料的冻结、附件卸载、分页读取与阅读证据回溯服务。
 */
@Service
@RequiredArgsConstructor
public class KnowledgeMaterials {
  /** 冻结正文触发私有附件卸载的字节阈值（16 KiB）。 */
  private static final int INLINE_MATERIAL_LIMIT_BYTES = 16384;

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
   * 具有持久化租约隔离的任务冻结材料与跨任务阅读溯源存储端口。
   */
  private final TaskMaterialStore tasks;

  /**
   * 可选的幂等附件上传入口，用于卸载超过内联预算的正文。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 在提交外部材料身份时复核当前任务和外部读取权限。 */
  private final TaskFence fence;

  public MaterialContent freeze(String owner, String documentId) {
    // 1. 按来源通过公开 API 校验归属并读取快照；收集条目保留用户备注。
    if (documentId.startsWith(MaterialView.CAPTURE_PREFIX)) {
      Snapshot c = captures.read(owner, documentId.substring(MaterialView.CAPTURE_PREFIX.length()));
      return captureMaterial(c, c.text());
    }
    // 2. 文档渲染为交换正文，校验单份材料预算并冻结版本、字节数与摘要。
    DocumentSnapshot doc = knowledge.readSnapshot(owner, documentId);
    return documentMaterial(doc.id(), doc.title(), doc.revision(), doc.content());
  }

  /** 冻结已核验的文章或收集引用，保留其精确修订。 */
  public MaterialContent freezeReference(String owner, WorkRef ref) {
    return switch (ref) {
      case DocumentRef document -> {
        KnowledgeApi.DocumentRevisionSnapshot snapshot =
            knowledge.readRevision(owner, document.documentId(), document.revision());
        yield documentMaterial(
            snapshot.id(), snapshot.title(), snapshot.revision(), snapshot.content());
      }
      case CaptureRef capture -> {
        Snapshot snapshot = captureSnapshot(owner, capture);
        yield captureMaterial(snapshot, snapshot.text());
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  public Snapshot captureSnapshot(String owner, CaptureRef ref) {
    Snapshot snapshot = captures.read(owner, ref.captureId());
    if (ref.revision() > 0) {
      checkRevision(ref.revision(), snapshot.revision());
    }
    return snapshot;
  }

  private MaterialContent documentMaterial(
      String id, String title, long revision, DocumentContent content) {
    String markdown = knowledge.renderMarkdown(content).markdown();
    return frozenMaterial(
        id, null, title, revision, markdown, MaterialCards.document(revision, markdown));
  }

  public DocumentWorkflowAdmission freezeWorkflow(String owner, DocumentWorkflowInput input) {
    DocumentWorkflowView target = input.view("read_source");
    if (DocumentWorkflowInput.ORGANIZE_CAPTURE.equals(input.type())) {
      Snapshot capture = captures.read(owner, input.captureId());
      checkRevision(input.captureRevision(), capture.revision());
      String body = input.providedText() == null ? capture.text() : input.providedText();
      DocumentWorkflowSource source =
          new DocumentWorkflowSource(
              target, input.digest(), capture.kind(), capture.sourceUrl(), input.sourceMode());
      return new DocumentWorkflowAdmission(source, captureMaterial(capture, body));
    }
    DocumentSnapshot doc = knowledge.readSnapshot(owner, input.documentId());
    checkRevision(input.baseRevision(), doc.revision());
    EditorNode node = findBlock(doc.content().editor(), input.blockId());
    String format =
        switch (node) {
          case DiagramNode diagram when diagram.attributes().sourceAssetId().value() != null ->
              "drawio";
          case CodeBlockNode code
              when "mermaid".equalsIgnoreCase(code.attributes().language().value()) ->
              "mermaid";
          case null, default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    DocumentWorkflowSource source =
        new DocumentWorkflowSource(target, input.digest(), format, null, null);
    String blockSummary = "选定图块：" + input.blockId();
    MaterialContent material =
        frozenMaterial(
            doc.id(),
            null,
            doc.title(),
            doc.revision(),
            blockSummary,
            MaterialCards.document(doc.revision(), blockSummary));
    return new DocumentWorkflowAdmission(source, material);
  }

  private static void checkRevision(long expected, long actual) {
    if (expected != actual) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  private static EditorNode findBlock(EditorNode node, String id) {
    if (id.equals(node.blockId())) {
      return node;
    }
    for (EditorNode child : node.children()) {
      EditorNode found = findBlock(child, id);
      if (found != null) {
        return found;
      }
    }
    return null;
  }

  private static MaterialContent captureMaterial(Snapshot capture, String text) {
    String body = MaterialBodyFormatter.buildCaptureBody(capture, text);
    MaterialCard card = MaterialCards.capture(capture, text);
    return frozenMaterial(null, capture.id(), capture.title(), capture.revision(), body, card);
  }

  private static MaterialContent frozenMaterial(
      String document,
      String capture,
      String title,
      long revision,
      String body,
      MaterialCard card) {
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    ResearchPolicy.materialBytes(body);
    String digest = ContentDigests.sha256(bytes);
    MaterialView metadata =
        MaterialView.builder()
            .id(UUID.randomUUID().toString())
            .documentId(document)
            .captureId(capture)
            .title(title)
            .revision(revision)
            .sha256(digest)
            .characters(body.length())
            .readCharacters(0)
            .byteSize(bytes.length)
            .card(card)
            .build();
    return new MaterialContent(metadata, body, null);
  }

  public MaterialContent freeze(RunLease lease, String document) {
    // 1. 优先复用已冻结材料；新材料先取得持久身份，才允许进行外部上传。
    Optional<MaterialContent> existing = tasks.material(lease, document);
    MaterialContent material =
        existing.isPresent()
            ? existing.get()
            : tasks.saveMaterial(lease, freeze(lease.ownerId(), document));
    return offloadIfNeeded(lease, document, material, true);
  }

  /**
   * 为已经过阅读或编辑核验的文档/收集引用懒冻结任务材料并补齐本轮阅读证据（正文按 64 KiB 安全截断且保证非空）。
   *
   * @param lease 当前运行租约
   * @param ref 已验证归属与阅读/创作证据的文档或收集引用
   * @return 持久化并记录阅读证据后的冻结材料
   */
  public MaterialContent freezeForCitation(RunLease lease, WorkRef ref) {
    if (lease == null || ref == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    MaterialContent candidate =
        switch (ref) {
          case DocumentRef document ->
              citationDocumentMaterial(lease.ownerId(), document.documentId());
          case CaptureRef capture -> citationCaptureMaterial(lease.ownerId(), capture.captureId());
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    String sourceId = candidate.metadata().sourceId();
    Optional<MaterialContent> existing = tasks.material(lease, sourceId);
    MaterialContent material =
        existing.isPresent() ? existing.get() : tasks.saveMaterial(lease, candidate);
    material = offloadIfNeeded(lease, sourceId, material, false);
    if (material != null && material.metadata().characters() > 0) {
      tasks.recordRead(lease, material.metadata().id(), 0, material.metadata().characters());
    }
    return material;
  }

  /**
   * 在通过 {@code read_ref(handle="c<n>")} 成功打开收集卡片后，幂等沉淀冻结材料并登记本轮阅读进度。
   *
   * @param lease 当前运行租约
   * @param formatted 已校验归属与修订的收集卡片材料内容
   * @param endOffset 本次读取到达的 UTF-16 字符终点
   */
  public void recordOpenedCapture(RunLease lease, MaterialContent formatted, int endOffset) {
    if (lease == null || formatted == null || formatted.metadata() == null) {
      return;
    }
    try {
      String sourceId = formatted.metadata().sourceId();
      Optional<MaterialContent> existing = tasks.material(lease, sourceId);
      MaterialContent saved =
          existing.isPresent() ? existing.get() : tasks.saveMaterial(lease, formatted);
      saved = offloadIfNeeded(lease, sourceId, saved, false);
      if (saved == null || saved.metadata().characters() <= 0) {
        return;
      }
      int recordedEnd = Math.min(Math.max(1, endOffset), saved.metadata().characters());
      tasks.recordRead(lease, saved.metadata().id(), 0, recordedEnd);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.AGENT_LEASE_LOST) {
        throw failure;
      }
    }
  }

  private MaterialContent citationDocumentMaterial(String owner, String documentId) {
    DocumentSnapshot doc = knowledge.readSnapshot(owner, documentId);
    String rendered = knowledge.renderMarkdown(doc.content()).markdown();
    String title = StringUtils.defaultIfBlank(doc.title(), doc.id());
    String bounded = MaterialBodyFormatter.boundCitationBody(rendered, title);
    return frozenMaterial(
        doc.id(),
        null,
        title,
        doc.revision(),
        bounded,
        MaterialCards.document(doc.revision(), bounded));
  }

  private MaterialContent citationCaptureMaterial(String owner, String captureId) {
    Snapshot capture = captures.read(owner, captureId);
    String title = StringUtils.defaultIfBlank(capture.title(), capture.id());
    String body = MaterialBodyFormatter.buildCaptureBody(capture, capture.text());
    String bounded = MaterialBodyFormatter.boundCitationBody(body, title);
    MaterialCard card = MaterialCards.capture(capture, capture.text());
    return frozenMaterial(null, capture.id(), title, capture.revision(), bounded, card);
  }

  private MaterialContent offloadIfNeeded(
      RunLease lease, String sourceId, MaterialContent material, boolean requireUploadApi) {
    if (material == null
        || material.body() == null
        || material.metadata().byteSize() <= INLINE_MATERIAL_LIMIT_BYTES) {
      return material;
    }
    AssetUploadApi api = uploads == null ? null : uploads.getIfAvailable();
    if (api == null) {
      if (requireUploadApi) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return material;
    }
    AssetView stored =
        api.uploadOnce(
            lease.ownerId(),
            material.metadata().id(),
            "agent-material-" + material.metadata().id() + ".md",
            "text/markdown",
            material.body().getBytes(StandardCharsets.UTF_8));
    return tasks.materialBlob(lease, sourceId, stored.id());
  }

  public MaterialContent external(
      RunLease lease, String id, String source, String title, String body) {
    return external(lease, id, source, title, body, MaterialCards.text(null, body));
  }

  public MaterialContent external(
      RunLease lease, String id, String source, String title, String body, MaterialCard card) {
    return external(lease, id, source, title, body, card, null);
  }

  /** 在写入材料与会话事件的同一事务中复核外部读取权限。 */
  public MaterialContent external(
      RunLease lease,
      String id,
      String source,
      String title,
      String body,
      MaterialCard card,
      Runnable beforeCommit) {
    ResearchPolicy.materialBytes(body);
    MaterialCard resolved = card != null ? card : MaterialCards.text(null, body);
    return saveExternal(lease, id, source, title, body, resolved, beforeCommit);
  }

  /** 只供受控网页提取使用，普通知识与连接材料仍为64KiB。 */
  public MaterialContent webpage(
      RunLease lease, String id, String source, String title, String body) {
    return webpage(
        lease, id, source, title, body, MaterialCards.webPage(null, body, null, List.of()));
  }

  /** 只供受控网页提取使用，普通知识与连接材料仍为64KiB。 */
  public MaterialContent webpage(
      RunLease lease, String id, String source, String title, String body, MaterialCard card) {
    if (!source.startsWith("tavily:extract:") && !source.startsWith("tavily:crawl:")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ResearchPolicy.webMaterialBytes(body);
    MaterialCard resolved =
        card != null ? card : MaterialCards.webPage(null, body, null, List.of());
    return saveExternal(lease, id, source, title, body, resolved, null);
  }

  private MaterialContent saveExternal(
      RunLease lease,
      String id,
      String source,
      String title,
      String body,
      MaterialCard card,
      Runnable beforeCommit) {
    // 1. 先保存不可变材料身份，存储端统一检查全任务累计预算。
    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
    String digest = ContentDigests.sha256(bytes);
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
            .card(card)
            .build();
    MaterialContent candidate = new MaterialContent(metadata, body, null);
    MaterialContent saved =
        beforeCommit == null
            ? tasks.saveMaterial(lease, candidate)
            : fence.fenced(
                lease,
                () -> {
                  beforeCommit.run();
                  return tasks.saveMaterial(lease, candidate);
                });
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
  }

  public String content(String owner, MaterialContent material) {
    return reader.content(owner, material);
  }

  public MaterialPage page(String owner, MaterialContent material, int offset) {
    return reader.page(owner, material, offset);
  }

  public MaterialPage read(RunLease lease, String document, int offset) {
    // 返回经完整性检查的实际分页后，才把此次 UTF-16 区间计入已读证据。
    MaterialContent material = freeze(lease, document);
    MaterialPage page = page(lease.ownerId(), material, offset);
    tasks.recordRead(lease, material.metadata().id(), offset, offset + page.text().length());
    return page;
  }

  /**
   * 按强类型材料引用分页回读原始冻结版本，并在当前运行租约内记录跨任务或本任务阅读溯源。
   *
   * @param lease 当前运行租约
   * @param ref 材料引用
   * @param offset 起始 UTF-16 偏移
   * @param limit 单页字符上限
   * @return 材料分页结果
   */
  public MaterialPage readByRef(RunLease lease, MaterialRef ref, int offset, int limit) {
    return reader.readByRef(lease, ref, offset, limit);
  }

  public List<MaterialPage> evidence(RunLease lease) {
    // 1. 直接通过单职责材料端口读取当前任务已冻结材料，不再拉取整份会话快照。
    List<MaterialView> views = tasks.materialViews(lease);
    if (views.stream().mapToInt(MaterialView::readCharacters).sum() > 48000) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 2. 按已记录阅读终点选择页起点，沿用材料分页边界重读权威内容。
    ArrayList<MaterialPage> evidence = new ArrayList<MaterialPage>();
    for (MaterialView metadata : views) {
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
