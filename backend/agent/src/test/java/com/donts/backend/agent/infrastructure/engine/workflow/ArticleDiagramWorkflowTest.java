package com.donts.backend.agent.infrastructure.engine.workflow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import java.util.*;
import org.junit.jupiter.api.Test;

class ArticleDiagramWorkflowTest {
  @Test
  void onlyVisuallyApprovedVersionBecomesSingleReplacement() {
    var progress = mock(DocumentWorkflowProgress.class);
    var model = mock(WorkflowModel.class);
    var blocks = mock(BlockSources.class);
    var artifacts = mock(DocumentArtifacts.class);
    var visuals = mock(ArtifactVisuals.class);
    var candidates = mock(DocumentCandidates.class);
    var workflow =
        new ArticleDiagramWorkflow(progress, model, blocks, artifacts, visuals, candidates);
    var lease = RunLease.builder().build();
    var input = RunInput.builder().lease(lease).goal("改善布局").build();
    var target =
        DocumentWorkflowView.builder()
            .type("replace_article_diagram")
            .documentId("doc")
            .baseRevision(3L)
            .blockId("block")
            .build();
    var source = new DocumentWorkflowSource(target, "digest", "mermaid", null, null);
    when(blocks.readForWorkflow(eq(lease), eq("doc"), eq("block"), eq(3L), isNull()))
        .thenReturn(
            Map.of(
                "source", "old", "complete", true, "articleTitle", "MySQL", "nearbyText", "存储引擎"));
    when(model.generate(eq(lease), anyList(), any(), eq(ArticleDiagramWorkflow.Draft.class), any()))
        .thenReturn(
            new ArticleDiagramWorkflow.Draft("bad"),
            new ArticleDiagramWorkflow.Draft("crowded"),
            new ArticleDiagramWorkflow.Draft("good"));
    var invalid = artifact(1, ArtifactState.INVALID, null);
    var crowded = artifact(2, ArtifactState.READY, "hash2");
    var good = artifact(3, ArtifactState.READY, "hash3");
    when(artifacts.prepare(eq(lease), anyString(), any(), any()))
        .thenReturn(invalid, crowded, good);
    when(visuals.images(eq(lease), any(), eq(1)))
        .thenReturn(List.of(new ImageBlock(new Base64Source("image/png", "iVBORw0KGgo="))));
    when(model.generate(
            eq(lease), anyList(), any(), eq(ArticleDiagramWorkflow.Review.class), any()))
        .thenReturn(
            new ArticleDiagramWorkflow.Review("revise", List.of("遮挡")),
            new ArticleDiagramWorkflow.Review("pass", List.of()));
    var result =
        CandidateView.builder().status("ready").issues(List.of()).warnings(List.of()).build();
    when(candidates.prepare(eq(lease), anyString(), any(), any())).thenReturn(result);
    assertThat(workflow.prepare(input, source, () -> true)).isSameAs(result);
    var command = org.mockito.ArgumentCaptor.forClass(CandidateCommand.class);
    verify(candidates).prepare(eq(lease), anyString(), command.capture(), any());
    assertThat(command.getValue().operations())
        .isEqualTo(
            List.of(Map.of("type", "replace_artifact", "blockId", "block", "artifactId", "art")));
    verify(model, times(2))
        .generate(eq(lease), anyList(), any(), eq(ArticleDiagramWorkflow.Review.class), any());
    verify(progress)
        .save(
            eq(lease),
            eq("visual_review"),
            eq("diagram_review_2_1"),
            argThat(
                value ->
                    value instanceof ArticleDiagramWorkflow.ReviewProof proof
                        && proof.version() == 3
                        && proof.digest().equals("hash3")));
  }

  @Test
  void resumesMatchingVisualProofWithoutCallingModel() {
    var progress = mock(DocumentWorkflowProgress.class);
    var model = mock(WorkflowModel.class);
    var blocks = mock(BlockSources.class);
    var artifacts = mock(DocumentArtifacts.class);
    var visuals = mock(ArtifactVisuals.class);
    var candidates = mock(DocumentCandidates.class);
    var workflow =
        new ArticleDiagramWorkflow(progress, model, blocks, artifacts, visuals, candidates);
    var lease = RunLease.builder().build();
    var input = RunInput.builder().lease(lease).goal("调整").build();
    var target =
        DocumentWorkflowView.builder()
            .type("replace_article_diagram")
            .documentId("doc")
            .baseRevision(3L)
            .blockId("block")
            .build();
    var source = new DocumentWorkflowSource(target, "digest", "drawio", null, null);
    when(blocks.readForWorkflow(eq(lease), eq("doc"), eq("block"), eq(3L), isNull()))
        .thenReturn(Map.of("source", "old"));
    when(progress.get(lease, "diagram_draft_0", ArticleDiagramWorkflow.Draft.class))
        .thenReturn(new ArticleDiagramWorkflow.Draft("new"));
    var artifact = artifact(1, ArtifactState.READY, "digest");
    when(artifacts.prepare(eq(lease), anyString(), any(), any())).thenReturn(artifact);
    when(progress.get(lease, "diagram_review_0_1", ArticleDiagramWorkflow.ReviewProof.class))
        .thenReturn(
            new ArticleDiagramWorkflow.ReviewProof(
                "art", 1, "digest", new ArticleDiagramWorkflow.Review("pass", List.of())));
    var result =
        CandidateView.builder().status("ready").issues(List.of()).warnings(List.of()).build();
    when(candidates.prepare(eq(lease), anyString(), any(), any())).thenReturn(result);
    assertThat(workflow.prepare(input, source, () -> true)).isSameAs(result);
    verifyNoInteractions(model, visuals);
    var command = org.mockito.ArgumentCaptor.forClass(ArtifactCommand.class);
    verify(artifacts).prepare(eq(lease), anyString(), command.capture(), any());
    assertThat(command.getValue().kind()).isEqualTo(ArtifactKind.DRAWIO);
  }

  private static DocumentArtifact artifact(int version, ArtifactState state, String hash) {
    return DocumentArtifact.builder()
        .id("art")
        .version(version)
        .kind(ArtifactKind.MERMAID)
        .state(state)
        .sourceHash(hash)
        .pages(
            state == ArtifactState.READY
                ? List.of(new ArtifactPage("page", "png", 100, 100))
                : List.of())
        .build();
  }
}
