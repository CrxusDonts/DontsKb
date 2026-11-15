package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeskill.*;
import com.donts.backend.agent.application.codeskill.dto.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.infrastructure.engine.sandbox.PersonalCodeSkillRepository;
import io.agentscope.core.agent.RuntimeContext;
import java.util.*;
import org.junit.jupiter.api.Test;

class CodeSkillHarnessTest {
  @Test
  void changedSkillCannotReplaceTheRevisionFrozenBeforeLazyStartup() {
    var store = mock(com.donts.backend.agent.application.codeskill.port.CodeSkillStore.class);
    var old =
        CodeSkillView.builder()
            .id("skill")
            .name("plot")
            .status("active")
            .revision(1)
            .templateId("template")
            .build();
    var updated = old.toBuilder().revision(2).build();
    when(store.active("owner")).thenReturn(List.of(updated));
    when(store.find("owner", "skill")).thenReturn(Optional.of(updated));
    when(store.locked(eq("owner"), any()))
        .thenAnswer(c -> ((java.util.function.Supplier<?>) c.getArgument(1)).get());
    var service =
        new CodeSkills(
            store,
            mock(com.donts.backend.agent.application.codeartifact.CodeArtifacts.class),
            mock(com.donts.backend.agent.application.sandbox.SandboxRuns.class),
            java.time.Clock.systemUTC());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .build();
    assertThatThrownBy(() -> service.bind(lease, "run", "template", List.of(old)))
        .isInstanceOf(SandboxFailure.class)
        .hasMessage("code_skill_revoked");
    verify(store, never()).bind(any(), any(), any(), anyLong());
  }

  @Test
  void skillsAreOwnerBoundReadOnlyAndCachedResourcesRecheckRevocation() {
    var skills = mock(CodeSkills.class);
    var view =
        CodeSkillView.builder()
            .id(UUID.randomUUID().toString())
            .name("plot")
            .description("plot")
            .entrypoint("main.py")
            .parameters("")
            .artifact(new CodeArtifactRef(UUID.randomUUID().toString(), 1))
            .status("active")
            .revision(1)
            .build();
    when(skills.requireActive("owner", view.id(), 1)).thenReturn(view);
    var repo = new PersonalCodeSkillRepository(skills, "owner", List.of(view));
    var owner = RuntimeContext.builder().userId("owner").build();
    assertThat(repo.getAllSkills(owner)).hasSize(1);
    assertThat(repo.getAllSkills(RuntimeContext.builder().userId("other").build())).isEmpty();
    assertThat(repo.getAllSkills()).isEmpty();
    assertThat(repo.isWriteable()).isFalse();
    assertThatThrownBy(() -> repo.save(List.of(), true))
        .isInstanceOf(UnsupportedOperationException.class);
    assertThatThrownBy(() -> repo.delete("plot")).isInstanceOf(UnsupportedOperationException.class);
    var lazy = repo.resourcesFor("plot", owner);
    assertThat(lazy.read("SKILL.md")).isPresent();
    when(skills.requireActive("owner", view.id(), 1))
        .thenThrow(new SandboxFailure("code_skill_revoked"));
    assertThatThrownBy(() -> lazy.read("SKILL.md")).isInstanceOf(SandboxFailure.class);
    assertThatThrownBy(() -> repo.getAllSkills(owner)).isInstanceOf(SandboxFailure.class);
  }
}
