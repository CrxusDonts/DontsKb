package com.donts.backend.capture.application;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.capture.application.dto.CapturePromoteResult;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureAsset;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeApi.SourceCreation;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockquoteNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 负责将收集卡片（标题、来源、原文、正文快照、图片附件、追记）转换为知识库合法原生 schemaVersion=4 页面并创建。
 */
@Component
@RequiredArgsConstructor
public class CaptureDocumentPromoter {
  /**
   * 知识库页面标题最大码点数。
   */
  private static final int MAX_DOCUMENT_TITLE_CODE_POINTS = 200;

  /**
   * 超链接属性允许的最大长度。
   */
  private static final int MAX_LINK_HREF_LENGTH = 2048;

  /**
   * 外部网页 Markdown 中可能伪造内部私有资源引用的链接正则。
   */
  private static final Pattern ASSET_SCHEME_PATTERN = Pattern.compile("(?i)asset:[0-9a-f-]{36}");

  /**
   * 知识模块公开事务入口。
   */
  private final KnowledgeApi knowledge;

  /**
   * 可选附件元数据服务，仅当卡片或快照引用私有附件时解析。
   */
  private final ObjectProvider<AssetApi> assets;

  public CapturePromoteResult promote(
      String ownerId,
      CaptureWithEntries detail,
      CaptureSnapshot snapshot,
      String clientOperationId,
      String requestedTitle,
      String parentId,
      Integer position) {
    // 计算规范化的正式页面标题（≤200 码点且无控制字符）。
    Capture capture = detail.capture();
    String snapshotTitle = snapshot == null ? null : snapshot.title();
    String candidateTitle =
        StringUtils.isNotBlank(requestedTitle)
            ? requestedTitle
            : capture.displayTitle(snapshotTitle);
    String documentTitle = sanitizeDocumentTitle(candidateTitle);

    SourceCreation source =
        new SourceCreation("capture:" + capture.id(), requestedTitle, parentId, position);
    DocumentSnapshot created =
        knowledge.createFromSource(
            ownerId,
            clientOperationId,
            source,
            documentTitle,
            () -> convert(ownerId, detail, snapshot));
    return new CapturePromoteResult(created.id(), created.title());
  }

  private DocumentContent convert(
      String ownerId, CaptureWithEntries detail, CaptureSnapshot snapshot) {
    Capture capture = detail.capture();
    // 同一请求首次落库才需要附件元数据和新块标识。
    Map<String, AssetView> assetMetadata = loadAssetMetadata(ownerId, capture, snapshot);

    // 按顺序组装原生 Tiptap 节点：来源 -> 封面图 -> 原文 -> 正文快照或书签简介 -> 附件图片 -> 追记。
    List<EditorNode> blocks = new ArrayList<>();
    appendSourceSection(blocks, capture, snapshot);
    appendCoverImageSection(blocks, capture, snapshot, assetMetadata);
    appendRawTextSection(blocks, capture);
    appendSnapshotSection(blocks, capture, snapshot);
    appendAssetSection(blocks, capture, assetMetadata);
    appendEntriesSection(blocks, detail.entries());

    if (blocks.isEmpty()) {
      blocks.add(literalParagraph(""));
    }
    // 整篇交给原生正文契约检查预算，不能静默截掉末尾的附件或追记。
    DocNode root = new DocNode(blocks);
    return new DocumentContent(4, root);
  }

  private Map<String, AssetView> loadAssetMetadata(
      String ownerId, Capture capture, CaptureSnapshot snapshot) {
    Set<String> neededIds = new LinkedHashSet<>();
    for (CaptureAsset asset : capture.assets()) {
      neededIds.add(asset.assetId());
    }
    String coverAssetId = snapshot == null ? null : snapshot.coverAssetId();
    if (coverAssetId != null) {
      neededIds.add(coverAssetId);
    }
    if (neededIds.isEmpty()) {
      return Map.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    List<AssetView> owned = api.listOwned(ownerId, List.copyOf(neededIds));
    Map<String, AssetView> result = new LinkedHashMap<>();
    for (AssetView view : owned) {
      result.put(view.id(), view);
    }
    for (CaptureAsset asset : capture.assets()) {
      if (!result.containsKey(asset.assetId())) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    return result;
  }

  private void appendSourceSection(
      List<EditorNode> blocks, Capture capture, CaptureSnapshot snapshot) {
    if (capture.sourceUrl() == null) {
      return;
    }
    List<EditorNode> inlines = new ArrayList<>();
    inlines.add(new TextNode("来源：", List.of()));
    String url = capture.sourceUrl();
    if (url.length() <= MAX_LINK_HREF_LENGTH) {
      List<EditorMark> marks =
          List.of(
              new EditorMark(EditorMarkType.LINK.getCode(), Map.of(TiptapAttributes.HREF, url)));
      inlines.add(new TextNode(null, url, null, marks));
    } else {
      inlines.add(new TextNode(url, List.of()));
    }
    if (snapshot != null) {
      StringBuilder meta = new StringBuilder();
      if (StringUtils.isNotBlank(snapshot.siteName())) {
        meta.append(" · ").append(snapshot.siteName());
      }
      if (StringUtils.isNotBlank(snapshot.author())) {
        meta.append(" · ").append(snapshot.author());
      }
      if (!meta.isEmpty()) {
        inlines.add(new TextNode(meta.toString(), List.of()));
      }
    }
    blocks.add(new ParagraphNode(newBlockId(), inlines));
  }

  private void appendCoverImageSection(
      List<EditorNode> blocks,
      Capture capture,
      CaptureSnapshot snapshot,
      Map<String, AssetView> assetMetadata) {
    if (snapshot == null || snapshot.coverAssetId() == null) {
      return;
    }
    boolean alreadyAttached =
        capture.assets().stream()
            .anyMatch(asset -> asset.assetId().equals(snapshot.coverAssetId()));
    if (alreadyAttached) {
      return;
    }
    AssetView cover = assetMetadata.get(snapshot.coverAssetId());
    if (cover != null
        && EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(cover.contentType())) {
      blocks.add(assetBlock(cover, snapshot.title()));
    }
  }

  private void appendRawTextSection(List<EditorNode> blocks, Capture capture) {
    if (capture.rawText().isBlank()) {
      return;
    }
    if (capture.kind() == CaptureKind.LINK
        && capture.sourceUrl() != null
        && capture.rawText().strip().equals(capture.sourceUrl())) {
      return;
    }
    if (capture.kind() == CaptureKind.QUOTE) {
      BlockAttributes attrs = new BlockAttributes(FieldValue.of(newBlockId()));
      ParagraphNode quoteParagraph = literalParagraph(capture.rawText());
      blocks.add(new BlockquoteNode(attrs, null, List.of(quoteParagraph), null));
    } else {
      blocks.add(literalParagraph(capture.rawText()));
    }
  }

  private void appendSnapshotSection(
      List<EditorNode> blocks, Capture capture, CaptureSnapshot snapshot) {
    if (snapshot == null) {
      return;
    }
    if (!snapshot.hasReadableContent()) {
      if (capture.kind() == CaptureKind.LINK && StringUtils.isNotBlank(snapshot.description())) {
        blocks.add(literalParagraph(snapshot.description()));
      }
      return;
    }
    String safeMarkdown =
        ASSET_SCHEME_PATTERN.matcher(snapshot.readableMarkdown()).replaceAll("external-asset");
    try {
      DocumentContent parsed = knowledge.parseMarkdown(safeMarkdown, List.of()).content();
      for (EditorNode child : parsed.editor().children()) {
        if (child instanceof BlockNode) {
          blocks.add(child);
        }
      }
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.INVALID_INPUT
          && failure.getCode() != ErrorCode.PAYLOAD_TOO_LARGE
          && failure.getCode() != ErrorCode.NOT_FOUND) {
        throw failure;
      }
      blocks.add(literalParagraph(snapshot.readableMarkdown()));
    }
  }

  private void appendAssetSection(
      List<EditorNode> blocks, Capture capture, Map<String, AssetView> assetMetadata) {
    for (CaptureAsset asset : capture.assets()) {
      AssetView view = assetMetadata.get(asset.assetId());
      if (view != null) {
        blocks.add(assetBlock(view, view.fileName()));
      }
    }
  }

  private void appendEntriesSection(List<EditorNode> blocks, List<CaptureEntry> entries) {
    if (entries.isEmpty()) {
      return;
    }
    blocks.add(new HeadingNode(newBlockId(), 2, List.of(new TextNode("追记", List.of()))));
    for (CaptureEntry entry : entries) {
      blocks.add(literalParagraph(entry.body()));
    }
  }

  private static EditorNode assetBlock(AssetView asset, String altText) {
    String blockId = newBlockId();
    String resolvedAlt = StringUtils.defaultIfBlank(altText, asset.fileName());
    if (EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(asset.contentType())) {
      AssetImageAttributes attributes =
          new AssetImageAttributes(
              FieldValue.of(blockId),
              FieldValue.of(asset.id()),
              FieldValue.of(asset.fileName()),
              FieldValue.of(asset.contentType()),
              FieldValue.of(asset.size()),
              FieldValue.of(resolvedAlt),
              FieldValue.absent(),
              FieldValue.absent(),
              FieldValue.absent());
      return new AssetImageNode(attributes, null, null, null);
    }
    AttachmentAttributes attributes =
        new AttachmentAttributes(
            FieldValue.of(blockId),
            FieldValue.of(asset.id()),
            FieldValue.of(asset.fileName()),
            FieldValue.of(asset.contentType()),
            FieldValue.of(asset.size()),
            FieldValue.of(resolvedAlt));
    return new AttachmentNode(attributes, null, null, null);
  }

  private static ParagraphNode literalParagraph(String text) {
    List<EditorNode> children = new ArrayList<>();
    String[] lines = text.split("\\r\\n|\\r|\\n", -1);
    for (int index = 0; index < lines.length; index++) {
      if (index > 0) {
        children.add(new HardBreakNode(null, null, null, null));
      }
      if (!lines[index].isEmpty()) {
        children.add(new TextNode(lines[index], List.of()));
      }
    }
    TextBlockAttributes attributes =
        new TextBlockAttributes(FieldValue.of(newBlockId()), FieldValue.absent());
    return new ParagraphNode(attributes, null, children, null);
  }

  private static String sanitizeDocumentTitle(String raw) {
    if (StringUtils.isBlank(raw)) {
      return "收集材料";
    }
    StringBuilder cleaned = new StringBuilder();
    raw.codePoints()
        .forEach(
            cp -> {
              if (Character.isISOControl(cp) || (cp >= 0xD800 && cp <= 0xDFFF)) {
                cleaned.append(' ');
              } else {
                cleaned.appendCodePoint(cp);
              }
            });
    String stripped = cleaned.toString().replaceAll("\\s+", " ").strip();
    if (stripped.isEmpty() || !StandardCharsets.UTF_8.newEncoder().canEncode(stripped)) {
      return "收集材料";
    }
    return CaptureValidation.truncateCodePoints(stripped, MAX_DOCUMENT_TITLE_CODE_POINTS);
  }

  private static String newBlockId() {
    return UUID.randomUUID().toString();
  }
}
