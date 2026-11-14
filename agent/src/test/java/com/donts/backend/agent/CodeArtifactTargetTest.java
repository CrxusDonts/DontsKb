package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.sandbox.AssetArtifactDeliveryTarget;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.artifact.ArtifactDeliveryRequest;
import java.util.*;
import org.junit.jupiter.api.Test;

class CodeArtifactTargetTest {
  @Test
  void deliveryNeedsFrozenDraftAndForceCannotOverwriteOrChangeDestination() {
    var code = mock(CodeArtifacts.class);
    var lease = ExecutionLease.builder().ownerId("owner").runId("run").build();
    var target = new AssetArtifactDeliveryTarget(code, lease);
    var ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
    var request = new ArtifactDeliveryRequest("main.py", new byte[] {1}, "main.py", null, false);
    when(code.active(lease)).thenReturn(Optional.empty());
    assertThat(target.deliver(ctx, request).successful()).isFalse();
    var version =
        CodeArtifactVersion.builder()
            .id("draft")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null)))
            .build();
    when(code.active(lease)).thenReturn(Optional.of(version));
    assertThat(
            target
                .deliver(
                    ctx,
                    new ArtifactDeliveryRequest("main.py", new byte[] {1}, "main.py", null, true))
                .successful())
        .isFalse();
    assertThat(
            target
                .deliver(
                    ctx,
                    new ArtifactDeliveryRequest(
                        "main.py", new byte[] {1}, "changed.py", null, false))
                .successful())
        .isFalse();
    assertThat(target.deliver(RuntimeContext.empty(), request).successful()).isFalse();
    verify(code, never()).receive(any(), any(), any(), any());
  }
}
