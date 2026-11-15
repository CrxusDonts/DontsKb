package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.*;
import org.junit.jupiter.api.Test;

class ModelArtifactReferencesTest {
  @Test
  void referenceCompilesOnlyToTheExactCurrentReadyArtifact() {
    var refs = mock(ModelReferences.class);
    var artifacts = mock(DocumentArtifacts.class);
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    var ref =
        ModelReference.builder()
            .ref("opaque")
            .kind("artifact")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .objectId("id")
            .version(2)
            .digest("hash")
            .build();
    var artifact =
        DocumentArtifact.builder()
            .id("id")
            .version(2)
            .sourceHash("hash")
            .state(ArtifactState.READY)
            .build();
    when(refs.resolve(lease, "opaque", "artifact")).thenReturn(ref);
    when(artifacts.ready(lease)).thenReturn(List.of(artifact));
    var compiler = new ModelArtifactReferences(refs, artifacts);
    var input =
        Map.of(
            "type", "doc", "content", List.of(Map.of("type", "artifact", "artifactRef", "opaque")));
    assertThat(compiler.resolve(lease, input).toString())
        .contains("artifactId=id")
        .doesNotContain("artifactRef");
    when(artifacts.ready(lease)).thenReturn(List.of(artifact.toBuilder().version(3).build()));
    assertThatThrownBy(() -> compiler.resolve(lease, input)).isInstanceOf(RuntimeException.class);
  }
}
