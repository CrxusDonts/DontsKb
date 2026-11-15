package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.content.*;
import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.*;
import org.junit.jupiter.api.Test;

class ArtifactCandidateTest {
  @Test
  void onlyMatchingReadyArtifactCanIntroduceOrReplaceSpecialSource() {
    Map<String, Object> node =
        Map.of(
            "type",
            "codeBlock",
            "attrs",
            Map.of("language", "mermaid", "blockId", "diagram"),
            "content",
            List.of(Map.of("type", "text", "text", "graph TD; A-->B")));
    DocumentContent content =
        new DocumentContent(
            4,
            com.donts.backend.common.json.JsonUtils.fromJson(
                com.donts.backend.common.json.JsonUtils.toJson(
                    Map.of("type", "doc", "content", List.of(node))),
                com.donts.backend.knowledge.domain.content.editor.model.EditorNode.class));
    var artifact =
        DocumentArtifact.builder()
            .id("artifact")
            .version(1)
            .state(ArtifactState.READY)
            .node(node)
            .build();
    assertThat(CandidateArtifacts.check(null, content, List.of())).isNotEmpty();
    assertThat(CandidateArtifacts.check(null, content, List.of(artifact))).isEmpty();
    assertThat(
            CandidateArtifacts.check(
                null, content, List.of(artifact.toBuilder().state(ArtifactState.INVALID).build())))
        .isNotEmpty();
    var resolved =
        ArtifactReferences.resolve(
            Map.of(
                "type",
                "doc",
                "content",
                List.of(Map.of("type", "artifact", "artifactId", "artifact"))),
            List.of(artifact));
    assertThat(resolved.toString()).contains("codeBlock", "graph TD").doesNotContain("artifactId");
    assertThatThrownBy(
            () ->
                ArtifactReferences.resolve(
                    Map.of(
                        "type",
                        "artifact",
                        "artifactId",
                        "artifact",
                        "attrs",
                        Map.of("language", "javascript")),
                    List.of(artifact)))
        .isInstanceOf(ArtifactSourceException.class);
  }

  @Test
  void actualArtifactTemplatesWithoutBlockIdsAreValidProofsForServerAssignedBlocks() {
    var template =
        Map.<String, Object>of(
            "type",
            "codeBlock",
            "attrs",
            Map.of("language", "mermaid"),
            "content",
            List.of(Map.of("type", "text", "text", "graph TD; A-->B")));
    var actual = new LinkedHashMap<>(template);
    actual.put("attrs", Map.of("language", "mermaid", "blockId", "server-assigned"));
    var content =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(
                Map.of(
                    "schemaVersion",
                    4,
                    "editor",
                    Map.of("type", "doc", "content", List.of(actual)))),
            DocumentContent.class);
    var ready =
        DocumentArtifact.builder()
            .id("artifact")
            .version(1)
            .state(ArtifactState.READY)
            .node(template)
            .build();
    assertThat(CandidateArtifacts.check(null, content, List.of(ready))).isEmpty();
  }
}
