package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeskill.*;
import com.donts.backend.agent.application.codeskill.dto.*;
import com.donts.backend.agent.application.codeskill.port.*;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.common.error.*;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class CodeSkillPolicyTest {
  @Test
  void reactivatingARevokedSkillCannotHideAnotherActiveSkillAtCapacity() {
    var store = mock(CodeSkillStore.class);
    var code = mock(CodeArtifacts.class);
    when(store.locked(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var ref = new CodeArtifactRef(UUID.randomUUID().toString(), 1);
    var manifest =
        CodeArtifactManifest.builder()
            .title("plot")
            .runtime("python")
            .entrypoint("main.py")
            .templateId("fixed")
            .files(
                List.of(
                    new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                    new CodeArtifactFile(
                        CodeFileRole.ENVIRONMENT, "runtime.json", "runtime.json", null, null)))
            .build();
    var version =
        CodeArtifactVersion.builder()
            .manifest(manifest)
            .files(manifest.files())
            .state("published")
            .build();
    when(code.get("owner", ref)).thenReturn(version);
    var revoked =
        CodeSkillView.builder()
            .id(UUID.randomUUID().toString())
            .name("plot")
            .status("revoked")
            .revision(2)
            .build();
    when(store.named("owner", "plot")).thenReturn(Optional.of(revoked));
    var active =
        java.util.stream.IntStream.range(0, 20)
            .mapToObj(
                i ->
                    CodeSkillView.builder()
                        .id(UUID.randomUUID().toString())
                        .name("skill-" + i)
                        .status("active")
                        .revision(1)
                        .build())
            .toList();
    when(store.active("owner")).thenReturn(active);
    var command =
        CodeSkillCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(2)
            .artifact(ref)
            .name("plot")
            .description("plot")
            .entrypoint("main.py")
            .parameters("")
            .build();
    var service = new CodeSkills(store, code, mock(SandboxRuns.class), Clock.systemUTC());
    assertThatThrownBy(() -> service.publish("owner", command))
        .isInstanceOf(BusinessException.class);
    verify(store, never()).save(anyString(), any());
    when(store.active("owner")).thenReturn(active.subList(0, 19));
    assertThat(service.publish("owner", command).status()).isEqualTo("active");
  }

  @Test
  void publicationIsExplicitFixedVersionAndReplayDoesNotRepublish() {
    var store = mock(CodeSkillStore.class);
    var code = mock(CodeArtifacts.class);
    var runs = mock(SandboxRuns.class);
    when(store.locked(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var service = new CodeSkills(store, code, runs, Clock.systemUTC());
    var ref = new CodeArtifactRef(UUID.randomUUID().toString(), 1);
    when(code.get("owner", ref))
        .thenReturn(
            CodeArtifactVersion.builder()
                .manifest(
                    CodeArtifactManifest.builder()
                        .title("plot")
                        .runtime("python")
                        .entrypoint("main.py")
                        .templateId("fixed")
                        .files(
                            List.of(
                                new CodeArtifactFile(
                                    CodeFileRole.SOURCE, "main.py", "main.py", null, null),
                                new CodeArtifactFile(
                                    CodeFileRole.ENVIRONMENT,
                                    "runtime.json",
                                    "runtime.json",
                                    null,
                                    null)))
                        .build())
                .files(
                    List.of(
                        new CodeArtifactFile(
                            CodeFileRole.SOURCE, "main.py", "main.py", null, null)))
                .state("published")
                .build());
    var command =
        CodeSkillCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .artifact(ref)
            .name("draw-chart")
            .description("按输入绘图")
            .entrypoint("main.py")
            .parameters("读取inputs目录下的输入文件")
            .build();
    var first = service.publish("owner", command);
    assertThat(first.artifact()).isEqualTo(ref);
    assertThat(first.status()).isEqualTo("active");
    assertThat(first.revision()).isEqualTo(1);
    when(store.replay("owner", command.operationId(), CodeSkills.fingerprint(command)))
        .thenReturn(Optional.of(first));
    assertThat(service.publish("owner", command)).isEqualTo(first);
    verify(store, times(1)).save(eq("owner"), any());
    when(store.find("owner", first.id())).thenReturn(Optional.of(first));
    assertThatThrownBy(() -> service.revoke("owner", first.id(), UUID.randomUUID().toString(), 9))
        .isInstanceOf(BusinessException.class);
    var revoked = service.revoke("owner", first.id(), UUID.randomUUID().toString(), 1);
    assertThat(revoked.status()).isEqualTo("revoked");
    when(store.find("owner", first.id())).thenReturn(Optional.of(revoked));
    assertThatThrownBy(() -> service.requireActive("owner", first.id(), first.revision()))
        .isInstanceOf(SandboxFailure.class);
  }

  @Test
  void otherOwnerAndDraftVersionsCannotBecomeSkills() {
    var store = mock(CodeSkillStore.class);
    when(store.locked(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var code = mock(CodeArtifacts.class);
    var service = new CodeSkills(store, code, mock(SandboxRuns.class), Clock.systemUTC());
    var ref = new CodeArtifactRef(UUID.randomUUID().toString(), 1);
    when(code.get("owner", ref)).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    var command =
        CodeSkillCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0)
            .artifact(ref)
            .name("plot")
            .description("plot")
            .entrypoint("main.py")
            .parameters("")
            .build();
    assertThatThrownBy(() -> service.publish("owner", command))
        .isInstanceOf(BusinessException.class);
    verify(store, never()).save(anyString(), any());
  }

  @Test
  void replayingOldPublicationCannotStopRunsBoundToANewerRevision() {
    var store = mock(CodeSkillStore.class);
    var runs = mock(SandboxRuns.class);
    when(store.locked(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    var command =
        CodeSkillCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .artifact(new CodeArtifactRef(UUID.randomUUID().toString(), 1))
            .name("plot")
            .description("plot")
            .entrypoint("main.py")
            .parameters("")
            .build();
    var old =
        CodeSkillView.builder()
            .id(UUID.randomUUID().toString())
            .status("active")
            .revision(1)
            .build();
    var latest = old.toBuilder().revision(2).build();
    when(store.replay("owner", command.operationId(), CodeSkills.fingerprint(command)))
        .thenReturn(Optional.of(old));
    when(store.find("owner", old.id())).thenReturn(Optional.of(latest));
    when(store.runs("owner", old.id())).thenReturn(List.of("new-run"));
    when(store.bindings("owner", "new-run")).thenReturn(Map.of(old.id(), 2L));
    var service = new CodeSkills(store, mock(CodeArtifacts.class), runs, Clock.systemUTC());
    assertThat(service.publish("owner", command)).isEqualTo(old);
    verifyNoInteractions(runs);
  }
}
