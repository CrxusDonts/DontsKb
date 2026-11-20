package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;

/**
 * 校验同一任务中 READY 作品的源码和预览；同一块的源码未变时，允许修改排版。
 */
public final class CandidateArtifacts {
  /**
   * 候选正文根诊断指针。
   */
  private static final String BODY_POINTER = "/body";

  /**
   * Tiptap 节点属性映射字段名。
   */
  private static final String FIELD_ATTRS = "attrs";

  private CandidateArtifacts() {}

  public static List<DraftIssue> check(
      DocumentContent before, DocumentContent after, List<DocumentArtifact> ready) {
    Map<String, Object> existing = new HashMap<>();
    if (before != null) {
      collect(before.editor(), existing);
    }
    List<Object> proofs =
        ready.stream()
            .filter(a -> a.state() == ArtifactState.READY)
            .map(CandidateArtifacts::proof)
            .filter(Objects::nonNull)
            .toList();
    List<DraftIssue> issues = new ArrayList<>();
    checkProof(after.editor(), BODY_POINTER, existing, proofs, issues);
    return List.copyOf(issues);
  }

  public static Object fingerprint(EditorNode node) {
    return source(node);
  }

  private static void checkProof(
      EditorNode node,
      String path,
      Map<String, Object> existing,
      List<Object> proofs,
      List<DraftIssue> issues) {
    Object value = source(node);
    if (value != null
        && !value.equals(existing.get(node.blockId()))
        && !proofs.contains(value)
        && issues.isEmpty()) {
      issues.add(
          new DraftIssue(
              CandidateIssueCode.ARTIFACT_PROOF_REQUIRED.getCode(),
              path,
              "新作品必须引用当前任务READY版本；源码、预览及声明必须一致。",
              null,
              Map.of()));
    }
    for (int i = 0; i < node.children().size(); i++) {
      checkProof(node.children().get(i), path + "/content/" + i, existing, proofs, issues);
    }
  }

  private static void collect(EditorNode node, Map<String, Object> sources) {
    Object source = source(node);
    if (source != null) {
      sources.put(node.blockId(), source);
    }
    node.children().forEach(child -> collect(child, sources));
  }

  private static Object proof(DocumentArtifact artifact) {
    Map<String, Object> node = new LinkedHashMap<>(artifact.node());
    Map<String, Object> attrs =
        new LinkedHashMap<>((Map<String, Object>) node.getOrDefault(FIELD_ATTRS, Map.of()));
    attrs.putIfAbsent(TiptapAttributes.BLOCK_ID, artifact.id());
    node.put(FIELD_ATTRS, attrs);
    EditorNode parsed = JsonUtils.fromJson(JsonUtils.toJson(node), EditorNode.class);
    return source(parsed);
  }

  private static Object source(EditorNode node) {
    if (node instanceof CodeBlockNode code
        && ArtifactKind.MERMAID.getCode().equalsIgnoreCase(code.attributes().language().value())) {
      return List.of(ArtifactKind.MERMAID.getCode(), code.children());
    }
    if (node instanceof DiagramNode diagram) {
      return Arrays.asList(
          ArtifactKind.DRAWIO.getCode(),
          diagram.attributes().sourceAssetId().value(),
          diagram.attributes().previewAssetId().value());
    }
    if (node instanceof HtmlEmbedNode html) {
      return List.of(
          ArtifactKind.HTML.getCode(),
          html.attributes().assetId().value(),
          html.attributes().filename().value(),
          html.attributes().size().value(),
          html.attributes().externalResources().value());
    }
    if (node instanceof AssetImageNode image) {
      return List.of(
          ArtifactKind.IMAGE.getCode(),
          image.attributes().assetId().value(),
          image.attributes().filename().value(),
          image.attributes().mimeType().value(),
          image.attributes().size().value());
    }
    return null;
  }
}
