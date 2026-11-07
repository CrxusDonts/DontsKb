package com.donts.backend.capture.application.workflow;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.workflow.CaptureWorkflowStore.BatchReplay;
import com.donts.backend.capture.application.workflow.CaptureWorkflowStore.ConfirmationReplay;
import com.donts.backend.capture.application.workflow.CaptureWorkflowStore.StoredPreview;
import com.donts.backend.capture.application.workflow.dto.BatchInput;
import com.donts.backend.capture.application.workflow.dto.BatchReceipt;
import com.donts.backend.capture.application.workflow.dto.CaptureChange;
import com.donts.backend.capture.application.workflow.dto.ConfirmationReceipt;
import com.donts.backend.capture.application.workflow.dto.PreviewInput;
import com.donts.backend.capture.application.workflow.dto.PreviewResponse;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAction;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.domain.repository.CaptureRepository;
import com.donts.backend.capture.domain.workflow.model.CaptureBatchAction;
import com.donts.backend.capture.domain.workflow.model.CapturePreviewMode;
import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class CaptureWorkflowService {
  /**
   * 卡片实际材料、修订及关联的事务边界。
   */
  private final CaptureRepository cards;

  /**
   * 私有冻结预览和独立成功回执的持久化边界。
   */
  private final CaptureWorkflowStore workflows;

  /**
   * 真实资源元数据；纯文字工作流无需启用附件。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 知识模块公共事务入口，不绕过正文校验、修订、历史或创建幂等。
   */
  private final KnowledgeApi knowledge;

  /**
   * 服务器业务时钟，预览有效三十分钟。
   */
  private final Clock clock;

  @Transactional
  public PreviewResponse preview(String ownerId, PreviewInput input) {
    // 1. 先按账号串行化，并重放已经冻结的同输入预览，不重新生成块身份或材料。
    if (!cards.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String requestHash =
        digest(
            new PreviewFingerprint(
                input.mode().getCode(),
                input.items(),
                input.title(),
                input.parentId(),
                input.position(),
                input.targetDocumentId(),
                input.targetBaseRevision()));
    Optional<StoredPreview> previous = workflows.findPreview(ownerId, input.clientOperationId());
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(requestHash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().preview();
    }

    // 2. 冻结所有卡片的原文、备注、来源与资源；目标原生树只追加新块，不转换已有块。
    List<Capture> selected = loadMaterials(ownerId, input.items(), false);
    List<EditorNode> generated = materialBlocks(ownerId, selected);
    DocumentContent content;
    String title = input.title();
    if (input.mode() == CapturePreviewMode.APPEND) {
      DocumentSnapshot target = knowledge.readSnapshot(ownerId, input.targetDocumentId());
      if (target.revision() != input.targetBaseRevision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      DocNode existing = (DocNode) target.content().editor();
      List<EditorNode> children = new ArrayList<>(existing.children());
      children.addAll(generated);
      content =
          new DocumentContent(
              4, new DocNode(existing.attributes(), existing.text(), children, existing.marks()));
      title = target.title();
    } else {
      if (input.parentId() != null) {
        knowledge.requireActiveDocuments(ownerId, List.of(input.parentId()));
      }
      content = new DocumentContent(4, new DocNode(null, null, generated, null));
    }
    if (content.assetReferences().size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 3. 只保存有有效期的私有预览，不创建正式页面；摘要包含最终完整原生正文。
    Instant expiresAt = clock.instant().truncatedTo(ChronoUnit.MICROS).plusSeconds(1800);
    PreviewResponse unsigned =
        new PreviewResponse(
            input.clientOperationId(),
            input.mode().getCode(),
            title,
            input.parentId(),
            input.position(),
            input.targetDocumentId(),
            input.targetBaseRevision(),
            input.items(),
            content,
            "",
            expiresAt);
    PreviewResponse result =
        new PreviewResponse(
            unsigned.id(),
            unsigned.mode(),
            unsigned.title(),
            unsigned.parentId(),
            unsigned.position(),
            unsigned.targetDocumentId(),
            unsigned.targetBaseRevision(),
            unsigned.items(),
            unsigned.content(),
            digest(unsigned),
            unsigned.expiresAt());
    workflows.insertPreview(ownerId, input.clientOperationId(), requestHash, result);
    return result;
  }

  public PreviewResponse getPreview(String ownerId, String operationId) {
    return workflows
        .findPreview(ownerId, CaptureInput.id(operationId))
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
        .preview();
  }

  @Transactional
  public ConfirmationReceipt confirm(String ownerId, String operationId, String expectedDigest) {
    String id = CaptureInput.id(operationId);
    if (expectedDigest == null || !expectedDigest.matches("[0-9a-f]{64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!cards.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }

    // 1. 已成功的操作先返回独立回执；预览过期、卡片或页面后续变化均不能导致重复写入。
    Optional<ConfirmationReplay> previous = workflows.findConfirmation(ownerId, id);
    if (previous.isPresent()) {
      if (!previous.get().digest().equals(expectedDigest)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    PreviewResponse preview =
        workflows
            .findPreview(ownerId, id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
            .preview();
    if (!preview.digest().equals(expectedDigest)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!clock.instant().isBefore(preview.expiresAt())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 2. 任何材料修订、状态或目标修订变化均拒绝整次确认；先验证卡片关系容量再写页面。
    List<Capture> selected = loadMaterials(ownerId, preview.items(), true);
    DocumentSnapshot written = writePreviewDocument(ownerId, id, preview, selected);

    // 3. 页面创建或 CAS 保存、所有卡片关联及原始回执同事务，后续任一步失败全部回滚。
    List<CaptureChange> changes = new ArrayList<>();
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    for (Capture card : selected) {
      Set<String> links = new LinkedHashSet<>(card.documentIds());
      links.add(written.id());
      Capture changed = card.withDocuments(card.revision(), List.copyOf(links), now);
      if (!cards.update(changed, card.revision())) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      cards.replaceDocumentLinks(ownerId, card.id(), changed.documentIds());
      changes.add(
          new CaptureChange(
              changed.id(),
              changed.revision(),
              changed.organizationState().getCode(),
              changed.trashedAt()));
    }
    ConfirmationReceipt receipt =
        new ConfirmationReceipt(written.id(), written.revision(), changes);
    workflows.recordConfirmation(ownerId, id, expectedDigest, receipt);
    return receipt;
  }

  private DocumentSnapshot writePreviewDocument(
      String ownerId, String id, PreviewResponse preview, List<Capture> selected) {
    CapturePreviewMode mode = CapturePreviewMode.fromCode(preview.mode());
    for (Capture card : selected) {
      if (card.documentIds().size() >= 50
          && (mode == CapturePreviewMode.CREATE
              || !card.documentIds().contains(preview.targetDocumentId()))) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    if (mode == CapturePreviewMode.APPEND) {
      DocumentSnapshot current;
      try {
        current = knowledge.readSnapshot(ownerId, preview.targetDocumentId());
      } catch (BusinessException error) {
        if (error.getCode() == ErrorCode.NOT_FOUND) {
          throw new BusinessException(ErrorCode.REVISION_CONFLICT);
        }
        throw error;
      }
      if (current.revision() != preview.targetBaseRevision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      return knowledge.saveDocument(
          ownerId,
          preview.targetDocumentId(),
          preview.targetBaseRevision(),
          preview.title(),
          preview.content());
    } else {
      return knowledge.createDocument(
          ownerId, id, preview.title(), preview.content(), preview.parentId(), preview.position());
    }
  }

  @Transactional
  public BatchReceipt batch(String ownerId, BatchInput input) {
    if (!cards.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String requestHash =
        digest(new BatchFingerprint(input.items(), input.action().getCode(), input.documentIds()));
    Optional<BatchReplay> previous = workflows.findBatch(ownerId, input.clientOperationId());
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(requestHash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }

    // 1. 全部归属、修订、状态和最终关系容量校验完毕后，才能执行第一条卡片写入。
    Set<String> addedTargets = new LinkedHashSet<>();
    Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
    List<Capture> changedCards = planBatchChanges(ownerId, input, now, addedTargets);
    if (!addedTargets.isEmpty()) {
      knowledge.requireActiveDocuments(ownerId, List.copyOf(addedTargets));
    }

    // 2. 任一卡片 CAS 或引用失败，整个批处理和成功回执回滚；重试只能重放原成功结果。
    List<CaptureChange> changes = new ArrayList<>();
    for (int index = 0; index < changedCards.size(); index++) {
      Capture changed = changedCards.get(index);
      if (!cards.update(changed, input.items().get(index).baseRevision())) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      if (input.action() == CaptureBatchAction.LINK) {
        cards.replaceDocumentLinks(ownerId, changed.id(), changed.documentIds());
      }
      changes.add(
          new CaptureChange(
              changed.id(),
              changed.revision(),
              changed.organizationState().getCode(),
              changed.trashedAt()));
    }
    BatchReceipt receipt =
        new BatchReceipt(input.clientOperationId(), input.action().getCode(), changes);
    workflows.recordBatch(ownerId, input.clientOperationId(), requestHash, receipt);
    return receipt;
  }

  private List<Capture> planBatchChanges(
      String ownerId, BatchInput input, Instant now, Set<String> addedTargets) {
    List<Capture> changedCards = new ArrayList<>();
    for (CaptureSelection selection : input.items()) {
      Capture current =
          cards
              .findOwned(ownerId, selection.id())
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      Capture changed;
      if (input.action() == CaptureBatchAction.LINK) {
        for (String target : input.documentIds()) {
          if (!current.documentIds().contains(target)) {
            addedTargets.add(target);
          }
        }
        Set<String> targets = new LinkedHashSet<>(current.documentIds());
        targets.addAll(input.documentIds());
        changed = current.withDocuments(selection.baseRevision(), List.copyOf(targets), now);
      } else {
        changed =
            current.transition(
                selection.baseRevision(), CaptureAction.fromCode(input.action().getCode()), now);
      }
      changedCards.add(changed);
    }
    return changedCards;
  }

  private List<Capture> loadMaterials(
      String ownerId, List<CaptureSelection> items, boolean confirming) {
    List<Capture> selected = new ArrayList<>();
    for (CaptureSelection selection : items) {
      Capture card =
          cards
              .findOwned(ownerId, selection.id())
              .orElseThrow(
                  () ->
                      new BusinessException(
                          confirming ? ErrorCode.REVISION_CONFLICT : ErrorCode.NOT_FOUND));
      card.requireRevision(selection.baseRevision());
      if (card.trashedAt() != null || card.organizationState() == OrganizationState.ARCHIVED) {
        throw new BusinessException(
            confirming ? ErrorCode.REVISION_CONFLICT : ErrorCode.INVALID_INPUT);
      }
      selected.add(card);
    }
    return selected;
  }

  private List<EditorNode> materialBlocks(String ownerId, List<Capture> selected) {
    Map<String, AssetView> metadata = ownedAssetMetadata(ownerId, selected);
    List<EditorNode> result = new ArrayList<>();
    for (int index = 0; index < selected.size(); index++) {
      Capture card = selected.get(index);
      result.add(
          new HeadingNode(
              new HeadingAttributes(
                  FieldValue.of(UUID.randomUUID().toString()),
                  FieldValue.absent(),
                  FieldValue.of(2)),
              null,
              List.of(
                  new TextNode(
                      null,
                      card.userTitle() == null ? "收集材料 " + (index + 1) : card.userTitle(),
                      null,
                      null)),
              null));
      if (!card.rawText().isEmpty()) {
        result.add(literalParagraph(card.rawText()));
      }
      if (card.note() != null) {
        result.add(literalParagraph("备注"));
        result.add(literalParagraph(card.note()));
      }
      for (String assetId : card.assetIds()) {
        result.add(materialAssetBlock(metadata.get(assetId)));
      }
      if (card.sourceUrl() != null) {
        result.add(literalParagraph("来源"));
        List<EditorMark> marks =
            card.sourceUrl().length() <= 2048
                ? List.of(new EditorMark("link", Map.of("href", card.sourceUrl())))
                : null;
        result.add(
            new ParagraphNode(
                new TextBlockAttributes(
                    FieldValue.of(UUID.randomUUID().toString()), FieldValue.absent()),
                null,
                List.of(new TextNode(null, card.sourceUrl(), null, marks)),
                null));
      }
    }
    return result;
  }

  private Map<String, AssetView> ownedAssetMetadata(String ownerId, List<Capture> selected) {
    // 私有资源只做一次真实元数据读取；引用去重预算不因多张卡片重复引用而错误计数。
    Set<String> ids = new LinkedHashSet<>();
    for (Capture card : selected) {
      ids.addAll(card.assetIds());
    }
    if (ids.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, AssetView> metadata = new HashMap<>();
    if (!ids.isEmpty()) {
      AssetApi api = assets.getIfAvailable();
      if (api == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      List<AssetView> found = api.listOwned(ownerId, List.copyOf(ids));
      for (AssetView asset : found) {
        metadata.put(asset.id(), asset);
      }
      if (found.size() != ids.size() || !metadata.keySet().equals(ids)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    return metadata;
  }

  private EditorNode materialAssetBlock(AssetView asset) {
    Set<String> imageTypes =
        Set.of("image/png", "image/jpeg", "image/gif", "image/webp", "image/avif");
    String blockId = UUID.randomUUID().toString();
    if (imageTypes.contains(asset.contentType())) {
      return new AssetImageNode(
          new AssetImageAttributes(
              FieldValue.of(blockId),
              FieldValue.of(asset.id()),
              FieldValue.of(asset.fileName()),
              FieldValue.of(asset.contentType()),
              FieldValue.of(asset.size()),
              FieldValue.of(asset.fileName()),
              FieldValue.absent(),
              FieldValue.absent(),
              FieldValue.absent()),
          null,
          null,
          null);
    } else {
      return new AttachmentNode(
          new AttachmentAttributes(
              FieldValue.of(blockId),
              FieldValue.of(asset.id()),
              FieldValue.of(asset.fileName()),
              FieldValue.of(asset.contentType()),
              FieldValue.of(asset.size()),
              FieldValue.of(asset.fileName())),
          null,
          null,
          null);
    }
  }

  private EditorNode literalParagraph(String text) {
    List<EditorNode> children = new ArrayList<>();
    String[] lines = text.split("\\r\\n|\\r|\\n", -1);
    for (int index = 0; index < lines.length; index++) {
      if (index > 0) {
        children.add(new HardBreakNode(null, null, null, null));
      }
      if (!lines[index].isEmpty()) {
        children.add(new TextNode(null, lines[index], null, null));
      }
    }
    return new ParagraphNode(
        new TextBlockAttributes(FieldValue.of(UUID.randomUUID().toString()), FieldValue.absent()),
        null,
        children,
        null);
  }

  private static String digest(Object value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256")
                  .digest(JsonUtils.toJson(value).getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException("Required SHA-256 digest unavailable", error);
    }
  }

  /**
   * 预览意图指纹；模式使用稳定业务编码。
   *
   * @param mode 整理模式
   * @param items 有序材料
   * @param title 新建标题
   * @param parentId 新建父页面
   * @param position 新建位置
   * @param targetDocumentId 追加目标
   * @param targetBaseRevision 追加修订
   */
  private record PreviewFingerprint(
      String mode,
      List<CaptureSelection> items,
      String title,
      String parentId,
      Integer position,
      String targetDocumentId,
      Long targetBaseRevision) {}

  /**
   * 批处理意图指纹。
   *
   * @param items 有序材料
   * @param action 动作稳定编码
   * @param documentIds 添加的页面关系
   */
  private record BatchFingerprint(
      List<CaptureSelection> items, String action, List<String> documentIds) {}
}
