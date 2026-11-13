package com.donts.backend.agent.application.content;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;

/**
 * 校验同一任务READY作品的真实源/预览证明，保留同块未变源的普通排版修改。
 */
public final class CandidateArtifacts {
  private CandidateArtifacts() {}

  public static List<DraftIssue> check(
      DocumentContent before,
      DocumentContent after,
      List<com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact> ready) {
    Map<String, Object> existing = new HashMap<>();
    if (before != null) {
      collect(before.editor(), existing);
    }
    List<Object> proofs =
        ready.stream()
            .filter(
                a ->
                    a.state()
                        == com.donts.backend.agent.application.content.artifact.dto.ArtifactState
                            .READY)
            .map(CandidateArtifacts::proof)
            .filter(Objects::nonNull)
            .toList();
    List<DraftIssue> issues = new ArrayList<>();
    checkProof(after.editor(), "/body", existing, proofs, issues);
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
              "ARTIFACT_PROOF_REQUIRED", path, "新作品必须引用当前任务READY版本；源码、预览及声明必须一致。", null, Map.of()));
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

  private static Object proof(
      com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact artifact) {
    Map<String, Object> node = new LinkedHashMap<>(artifact.node());
    Map<String, Object> attrs =
        new LinkedHashMap<>((Map<String, Object>) node.getOrDefault("attrs", Map.of()));
    attrs.putIfAbsent("blockId", artifact.id());
    node.put("attrs", attrs);
    EditorNode parsed =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(node), EditorNode.class);
    return source(parsed);
  }

  private static Object source(EditorNode node) {
    if (node instanceof CodeBlockNode code
        && "mermaid".equalsIgnoreCase(code.attributes().language().value())) {
      return List.of("mermaid", code.children());
    }
    if (node instanceof DiagramNode diagram) {
      return Arrays.asList(
          "drawio",
          diagram.attributes().sourceAssetId().value(),
          diagram.attributes().previewAssetId().value());
    }
    if (node instanceof HtmlEmbedNode html) {
      return List.of(
          "html",
          html.attributes().assetId().value(),
          html.attributes().filename().value(),
          html.attributes().size().value(),
          html.attributes().externalResources().value());
    }
    return null;
  }
}
