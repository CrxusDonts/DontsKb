package com.donts.backend.knowledge.application.exchange.workspace.planning;

import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.exchange.model.ArchiveManifest;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeWarningCode;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan.PlannedAsset;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan.Warning;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.web.util.UriComponents;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * 原生正文的页面、块、资源和链接同时重映射；告警和已用资源在单次规划内累积。
 */
@RequiredArgsConstructor
final class NativeContentRemapper {
  /**
   * 原始页面ID到新页面ID的完整索引。
   */
  private final Map<String, String> ids;

  /**
   * 按原始页面组织的块ID映射。
   */
  private final Map<String, Map<String, String>> blocks;

  /**
   * 原始资源ID到已校验规划资源的索引。
   */
  private final Map<String, PlannedAsset> assets;

  /**
   * 正文及手工附件实际使用的原始资源ID。
   */
  private final Set<String> used;

  /**
   * 当前归档规划累积的固定语义告警。
   */
  private final List<Warning> warnings;

  static void collectBlocks(EditorNode node, Map<String, String> mapping) {
    if (node.blockId() != null) {
      String id = node.blockId();
      mapping.put(id, UUID.randomUUID().toString());
    }
    for (EditorNode child : node.children()) {
      collectBlocks(child, mapping);
    }
  }

  private static void validateRoles(DocumentContent content, Map<String, PlannedAsset> resources) {
    Map<String, PlannedAsset> byNewId = new HashMap<>();
    for (PlannedAsset value : resources.values()) {
      byNewId.put(value.id(), value);
    }
    for (EditorAssetReference reference : content.nativeAssetReferences()) {
      PlannedAsset resource = byNewId.get(reference.assetId());
      if (resource == null) {
        throw ExchangeLimits.invalid();
      }
      boolean valid =
          switch (reference.usage()) {
            case IMAGE -> EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(resource.mimeType());
            case ATTACHMENT -> true;
            case HTML_EMBED ->
                resource.mimeType().equals(EditorMediaTypes.HTML_MIME_TYPE)
                    && resource.bytes().length <= 5 * 1024 * 1024;
            case DIAGRAM_SOURCE ->
                resource.mimeType().equals(EditorMediaTypes.PLAIN_TEXT_MIME_TYPE);
            case DIAGRAM_PREVIEW -> resource.mimeType().equals(EditorMediaTypes.PNG_MIME_TYPE);
          };
      if (!valid) {
        throw ExchangeLimits.invalid();
      }
    }
  }

  DocumentContent remap(ArchiveManifest.Page page) {
    EditorNode editor = remapNode(page.content().editor(), page.id(), page.path());
    DocumentContent checked = new DocumentContent(4, editor);
    validateRoles(checked, assets);
    return checked;
  }

  private EditorNode remapNode(EditorNode node, String documentId, String path) {
    List<EditorMark> marks = remapMarks(node, path);
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    Map<String, Object> attrs = attributes == null ? null : new LinkedHashMap<>(attributes);
    if (attrs != null) {
      if (attrs.get(TiptapAttributes.BLOCK_ID) instanceof String block) {
        attrs.put(TiptapAttributes.BLOCK_ID, blocks.get(documentId).get(block));
      }
      if (node.type().equals(EditorNodeType.INTERNAL_LINK)) {
        String target = (String) attrs.get(TiptapAttributes.TARGET_DOCUMENT_ID);
        if (!ids.containsKey(target)) {
          warnings.add(ExchangeWarningCode.UNSELECTED_LINK_AS_TEXT.at(path));
          return TiptapNodes.node(
              EditorNodeType.TEXT.getCode(),
              null,
              (String) attrs.get(TiptapAttributes.LABEL),
              null,
              marks);
        }
        attrs.put(TiptapAttributes.TARGET_DOCUMENT_ID, ids.get(target));
        if (attrs.get(TiptapAttributes.TARGET_BLOCK_ID) instanceof String targetBlock) {
          attrs.put(TiptapAttributes.TARGET_BLOCK_ID, blocks.get(target).get(targetBlock));
        }
      }
      remapAssets(attrs);
    }
    List<EditorNode> children = node.content() == null ? null : new ArrayList<>();
    if (children != null) {
      for (EditorNode child : node.children()) {
        children.add(remapNode(child, documentId, path));
      }
    }
    return TiptapNodes.node(node.type(), attrs, node.text(), children, marks);
  }

  private List<EditorMark> remapMarks(EditorNode node, String path) {
    List<EditorMark> marks = null;
    if (node.marks() != null) {
      marks = new ArrayList<>();
      for (EditorMark mark : node.styles()) {
        if (!EditorMarkType.LINK.getCode().equals(mark.type())) {
          marks.add(mark);
          continue;
        }
        URI href = URI.create((String) mark.attrs().get(TiptapAttributes.HREF));
        String target =
            !href.isAbsolute() && href.getPath().matches("/documents/[0-9a-fA-F-]{36}")
                ? href.getPath().substring(11)
                : null;
        if (target == null) {
          marks.add(mark);
        } else if (!ids.containsKey(target)) {
          warnings.add(ExchangeWarningCode.UNSELECTED_LINK_AS_TEXT.at(path));
        } else {
          String rewritten = "/documents/" + ids.get(target);
          UriComponents parsedHref = UriComponentsBuilder.fromUri(href).build();
          String rawBlock = parsedHref.getQueryParams().getFirst("block");
          if (rawBlock != null) {
            String originalBlock = URLDecoder.decode(rawBlock, StandardCharsets.UTF_8);
            String newBlock = blocks.get(target).get(originalBlock);
            if (newBlock == null) {
              warnings.add(ExchangeWarningCode.FRAGMENT_NOT_PRESERVED.at(path));
            } else {
              rewritten += "?block=" + URLEncoder.encode(newBlock, StandardCharsets.UTF_8);
            }
          }
          Map<String, Object> attributes = new LinkedHashMap<>(mark.attrs());
          attributes.put(TiptapAttributes.HREF, rewritten);
          marks.add(new EditorMark(EditorMarkType.LINK.getCode(), attributes));
        }
      }
    }
    return marks;
  }

  private void remapAssets(Map<String, Object> attrs) {
    for (String name :
        List.of(
            TiptapAttributes.ASSET_ID,
            TiptapAttributes.SOURCE_ASSET_ID,
            TiptapAttributes.PREVIEW_ASSET_ID)) {
      if (attrs.get(name) instanceof String id) {
        PlannedAsset asset = assets.get(id);
        if (asset == null) {
          throw ExchangeLimits.invalid();
        }
        used.add(id);
        attrs.put(name, asset.id());
        if (name.equals(TiptapAttributes.ASSET_ID)
            && (!asset.filename().equals(attrs.get(TiptapAttributes.FILENAME))
                || !asset.mimeType().equals(attrs.get(TiptapAttributes.MIME_TYPE))
                || !(attrs.get(TiptapAttributes.SIZE) instanceof Number number)
                || number.longValue() != asset.bytes().length)) {
          throw ExchangeLimits.invalid();
        }
      }
    }
  }
}
