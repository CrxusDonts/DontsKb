package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.*;

/**
 * 任务内作品引用解析；模型不能修改源码资产、MIME、外部声明或语言。
 */
public final class ArtifactReferences {
  /**
   * 固定引用字段。
   */
  private static final String BLOCK_ID = "blockId";

  /**
   * 固定引用字段。
   */
  private static final String ARTIFACT = "artifact";

  /**
   * 节点判别字段。
   */
  private static final String TYPE = "type";

  /**
   * 作品身份字段。
   */
  private static final String ARTIFACT_ID = "artifactId";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_ATTRS = "attrs";

  private ArtifactReferences() {}

  public static Object resolve(Object input, List<DocumentArtifact> ready) {
    if (input instanceof List<?> list) {
      return list.stream().map(item -> resolve(item, ready)).toList();
    }
    if (!(input instanceof Map<?, ?> map)) {
      return input;
    }
    if (ARTIFACT.equals(map.get(TYPE))) {
      if (!Set.of(TYPE, ARTIFACT_ID, FIELD_ATTRS).containsAll(map.keySet())) {
        throw failure();
      }
      String id = text(map, ARTIFACT_ID);
      if (map.containsKey(FIELD_ATTRS) && !(map.get(FIELD_ATTRS) instanceof Map<?, ?>)) {
        throw failure();
      }
      DocumentArtifact artifact =
          ready.stream()
              .filter(a -> a.id().equals(id) && a.state() == ArtifactState.READY)
              .findFirst()
              .orElseThrow(ArtifactReferences::failure);
      Map<String, Object> node = new LinkedHashMap<>(artifact.node());
      Map<String, Object> attrs =
          new LinkedHashMap<>((Map<String, Object>) node.getOrDefault(FIELD_ATTRS, Map.of()));
      if (map.get(FIELD_ATTRS) instanceof Map<?, ?> overrides) {
        for (Map.Entry<?, ?> entry : overrides.entrySet()) {
          if (!Set.of(
                  BLOCK_ID,
                  "title",
                  "caption",
                  "height",
                  "widthPercent",
                  "alignment",
                  "blockHeight")
              .contains(entry.getKey())) {
            throw failure();
          }
          attrs.put((String) entry.getKey(), entry.getValue());
        }
      }
      node.put(FIELD_ATTRS, attrs);
      return node;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      result.put((String) entry.getKey(), resolve(entry.getValue(), ready));
    }
    return result;
  }

  public static Object edits(
      Object input,
      List<DocumentArtifact> ready,
      com.donts.backend.knowledge.domain.content.model.DocumentContent before) {
    if (!(input instanceof List<?> operations)) {
      return input;
    }
    List<Object> result = new ArrayList<>();
    for (Object raw : operations) {
      if (raw instanceof Map<?, ?> op && "replace_artifact".equals(op.get(TYPE))) {
        if (!Set.of(TYPE, BLOCK_ID, ARTIFACT_ID).containsAll(op.keySet())) {
          throw failure();
        }
        String block = text(op, BLOCK_ID);
        String id = text(op, ARTIFACT_ID);
        com.donts.backend.knowledge.domain.content.editor.model.EditorNode old =
            find(before.editor(), block);
        if (old == null) {
          throw failure();
        }
        Map<String, Object> resolved =
            (Map<String, Object>) resolve(Map.of(TYPE, ARTIFACT, ARTIFACT_ID, id), ready);
        if (!old.type().getCode().equals(resolved.get(TYPE))) {
          throw failure();
        }
        Map<String, Object> attrs =
            new LinkedHashMap<>((Map<String, Object>) resolved.get(FIELD_ATTRS));
        for (String key :
            List.of(
                BLOCK_ID,
                "title",
                "caption",
                "height",
                "widthPercent",
                "alignment",
                "blockHeight")) {
          attrs.remove(key);
        }
        // Patch only verified source fields; formal operations apply against the current sequential
        // tree.
        if ("codeBlock".equals(resolved.get(TYPE))) {
          result.add(
              Map.of(TYPE, "set_content", BLOCK_ID, block, "content", resolved.get("content")));
        }
        result.add(Map.of(TYPE, "set_attributes", BLOCK_ID, block, "attributes", attrs));
      } else {
        result.add(resolve(raw, ready));
      }
    }
    return result;
  }

  private static com.donts.backend.knowledge.domain.content.editor.model.EditorNode find(
      com.donts.backend.knowledge.domain.content.editor.model.EditorNode node, String id) {
    if (Objects.equals(node.blockId(), id)) {
      return node;
    }
    for (com.donts.backend.knowledge.domain.content.editor.model.EditorNode child :
        node.children()) {
      com.donts.backend.knowledge.domain.content.editor.model.EditorNode found = find(child, id);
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
      if ((ARTIFACT.equals(map.get(TYPE)) || "replace_artifact".equals(map.get(TYPE)))
          && map.get(ARTIFACT_ID) instanceof String id) {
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
            "ARTIFACT_REFERENCE_INVALID",
            "/artifactId",
            "只可引用当前目标READY作品；仅覆盖标题/说明/排版属性，不能覆盖源和校验声明。",
            null,
            Map.of()));
  }
}
