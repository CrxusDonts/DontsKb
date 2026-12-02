package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.ContentEditOperationType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;

/**
 * 任务内作品引用解析；模型不能修改源码资产、MIME、外部声明或语言。
 */
public final class ArtifactReferences {
  /**
   * 正文中引用已准备作品的占位节点类型。
   */
  private static final String NODE_ARTIFACT = "artifact";

  /**
   * 模型在编辑操作中整图替换已有作品的操作类型。
   */
  private static final String OP_REPLACE_ARTIFACT = "replace_artifact";

  /**
   * 节点或操作判别字段名。
   */
  private static final String FIELD_TYPE = "type";

  /**
   * 作品身份引用字段名。
   */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /**
   * 节点属性映射字段名。
   */
  private static final String FIELD_ATTRS = "attrs";

  /**
   * 各类作品引用允许覆盖的排版属性白名单；严格对齐 TiptapNodes 节点属性契约。
   */
  private static final Map<ArtifactKind, Set<String>> OVERRIDABLE_BY_KIND =
      Map.of(
          ArtifactKind.IMAGE,
          Set.of(
              TiptapAttributes.BLOCK_ID,
              TiptapAttributes.ALT,
              TiptapAttributes.WIDTH_PERCENT,
              TiptapAttributes.ALIGNMENT,
              TiptapAttributes.BLOCK_HEIGHT),
          ArtifactKind.HTML,
          Set.of(
              TiptapAttributes.BLOCK_ID,
              TiptapAttributes.TITLE,
              TiptapAttributes.CAPTION,
              TiptapAttributes.HEIGHT,
              TiptapAttributes.WIDTH_PERCENT,
              TiptapAttributes.ALIGNMENT,
              TiptapAttributes.BLOCK_HEIGHT),
          ArtifactKind.DRAWIO,
          Set.of(
              TiptapAttributes.BLOCK_ID,
              TiptapAttributes.TITLE,
              TiptapAttributes.WIDTH_PERCENT,
              TiptapAttributes.ALIGNMENT,
              TiptapAttributes.BLOCK_HEIGHT),
          ArtifactKind.MERMAID,
          Set.of(
              TiptapAttributes.BLOCK_ID,
              TiptapAttributes.WIDTH_PERCENT,
              TiptapAttributes.ALIGNMENT,
              TiptapAttributes.BLOCK_HEIGHT));

  /**
   * replace_artifact 替换源字段时应剥离的全部排版覆盖属性集合。
   */
  private static final Set<String> OVERRIDABLE_ATTRS =
      Set.of(
          TiptapAttributes.BLOCK_ID,
          TiptapAttributes.TITLE,
          TiptapAttributes.ALT,
          TiptapAttributes.CAPTION,
          TiptapAttributes.HEIGHT,
          TiptapAttributes.WIDTH_PERCENT,
          TiptapAttributes.ALIGNMENT,
          TiptapAttributes.BLOCK_HEIGHT);

  private ArtifactReferences() {}

  public static Object resolve(Object input, List<DocumentArtifact> ready) {
    if (input instanceof List<?> list) {
      return list.stream().map(item -> resolve(item, ready)).toList();
    }
    if (!(input instanceof Map<?, ?> map)) {
      return input;
    }
    if (NODE_ARTIFACT.equals(map.get(FIELD_TYPE))) {
      return resolveArtifactNode(map, ready);
    }
    Map<String, Object> result = new LinkedHashMap<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      result.put((String) entry.getKey(), resolve(entry.getValue(), ready));
    }
    return result;
  }

  private static Map<String, Object> resolveArtifactNode(
      Map<?, ?> map, List<DocumentArtifact> ready) {
    if (!Set.of(FIELD_TYPE, FIELD_ARTIFACT_ID, FIELD_ATTRS).containsAll(map.keySet())) {
      throw failure();
    }
    String id = text(map, FIELD_ARTIFACT_ID);
    if (map.containsKey(FIELD_ATTRS) && !(map.get(FIELD_ATTRS) instanceof Map<?, ?>)) {
      throw failure();
    }
    DocumentArtifact artifact = readyArtifact(ready, id);
    return resolvedNode(map, artifact);
  }

  private static DocumentArtifact readyArtifact(List<DocumentArtifact> ready, String id) {
    return ready.stream()
        .filter(a -> a.id().equals(id) && a.state() == ArtifactState.READY)
        .findFirst()
        .orElseThrow(ArtifactReferences::failure);
  }

  private static Map<String, Object> resolvedNode(Map<?, ?> map, DocumentArtifact artifact) {
    Map<String, Object> node = new LinkedHashMap<>(artifact.node());
    Map<String, Object> attrs =
        new LinkedHashMap<>((Map<String, Object>) node.getOrDefault(FIELD_ATTRS, Map.of()));
    if (map.get(FIELD_ATTRS) instanceof Map<?, ?> overrides) {
      ArtifactKind effectiveKind =
          artifact.kind() != null ? artifact.kind() : inferKind(node.get(FIELD_TYPE));
      applyOverrides(effectiveKind, overrides, attrs);
    }
    node.put(FIELD_ATTRS, attrs);
    return node;
  }

  private static ArtifactKind inferKind(Object nodeType) {
    if (EditorNodeType.ASSET_IMAGE.getCode().equals(nodeType)) {
      return ArtifactKind.IMAGE;
    }
    if (EditorNodeType.HTML_EMBED.getCode().equals(nodeType)) {
      return ArtifactKind.HTML;
    }
    if (EditorNodeType.DIAGRAM.getCode().equals(nodeType)) {
      return ArtifactKind.DRAWIO;
    }
    if (EditorNodeType.CODE_BLOCK.getCode().equals(nodeType)) {
      return ArtifactKind.MERMAID;
    }
    return null;
  }

  private static void applyOverrides(
      ArtifactKind kind, Map<?, ?> overrides, Map<String, Object> attrs) {
    Set<String> allowed =
        kind == null ? Set.of() : OVERRIDABLE_BY_KIND.getOrDefault(kind, Set.of());
    for (Map.Entry<?, ?> entry : overrides.entrySet()) {
      Object key = entry.getKey();
      if (TiptapAttributes.ALT.equals(key) && kind != ArtifactKind.IMAGE) {
        if ((kind == ArtifactKind.HTML || kind == ArtifactKind.DRAWIO)
            && !overrides.containsKey(TiptapAttributes.TITLE)
            && entry.getValue() instanceof String altText
            && !altText.isBlank()) {
          attrs.put(TiptapAttributes.TITLE, altText);
        }
        continue;
      }
      if (!allowed.contains(key)) {
        throw failure();
      }
      attrs.put((String) key, entry.getValue());
    }
  }

  public static Object edits(
      Object input, List<DocumentArtifact> ready, String documentId, DocumentContent before) {
    if (!(input instanceof List<?> operations)) {
      return input;
    }
    List<Object> result = new ArrayList<>();
    Set<String> locallyReplacedBlocks = new HashSet<>();
    for (int index = 0; index < operations.size(); index++) {
      Object raw = operations.get(index);
      if (raw instanceof Map<?, ?> op && OP_REPLACE_ARTIFACT.equals(op.get(FIELD_TYPE))) {
        if (!Set.of(FIELD_TYPE, TiptapAttributes.BLOCK_ID, FIELD_ARTIFACT_ID)
            .containsAll(op.keySet())) {
          throw failure();
        }
        String block = text(op, TiptapAttributes.BLOCK_ID);
        String id = text(op, FIELD_ARTIFACT_ID);
        EditorNode old = find(before.editor(), block);
        if (old == null) {
          throw failure();
        }
        DocumentArtifact artifact = readyArtifact(ready, id);
        validateReplacementOrigin(artifact.sourceOrigin(), documentId, old);
        if (artifact.sourceOrigin() != null && !locallyReplacedBlocks.add(block)) {
          throw new ArtifactSourceException(
              new DraftIssue(
                  "artifact_replacement_duplicate",
                  "/operations/" + index,
                  "同一块只能局部替换一次。请用 revise_document_artifact 把后续编辑接到首个作品版本，再替换原块。",
                  null,
                  Map.of()));
        }
        Map<String, Object> resolved = resolvedNode(Map.of(), artifact);
        if (!old.type().getCode().equals(resolved.get(FIELD_TYPE))) {
          throw failure();
        }
        Map<String, Object> attrs =
            new LinkedHashMap<>((Map<String, Object>) resolved.get(FIELD_ATTRS));
        OVERRIDABLE_ATTRS.forEach(attrs::remove);
        // 只替换已核实的源字段；正式操作按顺序作用于当前文档树。
        if (EditorNodeType.CODE_BLOCK.getCode().equals(resolved.get(FIELD_TYPE))) {
          result.add(
              Map.of(
                  FIELD_TYPE,
                  ContentEditOperationType.SET_CONTENT.getCode(),
                  TiptapAttributes.BLOCK_ID,
                  block,
                  "content",
                  resolved.get("content")));
        }
        result.add(
            Map.of(
                FIELD_TYPE,
                ContentEditOperationType.SET_ATTRIBUTES.getCode(),
                TiptapAttributes.BLOCK_ID,
                block,
                "attributes",
                attrs));
      } else {
        result.add(resolve(raw, ready));
      }
    }
    return result;
  }

  static String blockFingerprint(EditorNode node) {
    return DocumentArtifacts.hash(JsonUtils.toCanonicalJson(node));
  }

  private static void validateReplacementOrigin(
      ArtifactOrigin origin, String documentId, EditorNode current) {
    if (origin != null
        && (!origin.documentId().equals(documentId)
            || !origin.blockId().equals(current.blockId())
            || !origin.blockFingerprint().equals(blockFingerprint(current)))) {
      throw new ArtifactSourceException(
          new DraftIssue(
              "artifact_source_changed",
              "/operations",
              "局部编辑对应的原作品块已变更或与目标不符。请重新读取该块源码后再修改。",
              null,
              Map.of()));
    }
  }

  private static EditorNode find(EditorNode node, String id) {
    if (Objects.equals(node.blockId(), id)) {
      return node;
    }
    for (EditorNode child : node.children()) {
      EditorNode found = find(child, id);
      if (found != null) {
        return found;
      }
    }
    return null;
  }

  public static Set<String> ids(Object input) {
    Set<String> ids = new LinkedHashSet<>();
    collectIds(input, ids);
    return ids;
  }

  private static void collectIds(Object input, Set<String> ids) {
    if (input instanceof List<?> items) {
      items.forEach(item -> collectIds(item, ids));
    } else if (input instanceof Map<?, ?> map) {
      if ((NODE_ARTIFACT.equals(map.get(FIELD_TYPE))
              || OP_REPLACE_ARTIFACT.equals(map.get(FIELD_TYPE)))
          && map.get(FIELD_ARTIFACT_ID) instanceof String id) {
        ids.add(id);
      }
      map.values().forEach(item -> collectIds(item, ids));
    }
  }

  private static String text(Map<?, ?> input, String field) {
    if (!(input.get(field) instanceof String value) || value.isBlank()) {
      throw failure();
    }
    return value;
  }

  private static ArtifactSourceException failure() {
    return new ArtifactSourceException(
        new DraftIssue(
            ArtifactIssueCode.ARTIFACT_REFERENCE_INVALID.getCode(),
            "/artifactId",
            "只可引用当前目标READY作品；仅覆盖标题/说明/排版属性，不能覆盖源和校验声明。",
            null,
            Map.of()));
  }
}
