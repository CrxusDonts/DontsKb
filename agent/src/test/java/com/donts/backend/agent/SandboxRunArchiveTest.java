package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.placement.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class SandboxRunArchiveTest {
  @Test
  void commandArchiveUsesRunAreaAndContainsNoProviderState() {
    var assets = mock(AssetMaintenanceApi.class);
    var commands = mock(SandboxCommandStore.class);
    var lease =
        ExecutionLease.builder()
            .ownerId(UUID.randomUUID().toString())
            .conversationId(UUID.randomUUID().toString())
            .taskId(UUID.randomUUID().toString())
            .runId(UUID.randomUUID().toString())
            .build();
    when(commands.run(lease.ownerId(), "sandbox"))
        .thenReturn(
            List.of(
                SandboxCommand.builder()
                    .callId("call")
                    .state("succeeded")
                    .stdout("output")
                    .stderr("")
                    .build()));
    var archive =
        new SandboxRunArchives(
            SandboxFixtures.provider(AssetMaintenanceApi.class, assets), commands);
    archive.save(lease, "sandbox");
    verify(assets)
        .putTemporary(
            eq(lease.ownerId()),
            eq(lease.runId()),
            argThat(p -> p.area() == TaskFileArea.RUNS && p.slotId().equals(lease.runId())),
            eq("execution.json"),
            eq("application/json"),
            argThat(
                bytes -> {
                  String text = new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
                  return text.contains("output")
                      && !text.contains("sealedState")
                      && !text.contains("remoteId");
                }));
  }
}
