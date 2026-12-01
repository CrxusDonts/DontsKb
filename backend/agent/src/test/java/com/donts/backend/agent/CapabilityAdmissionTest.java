package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.CapabilityAdmission;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class CapabilityAdmissionTest {
  @Test
  void unconfiguredProvidersAreFrozenForTheOwnerAndDoNotExposeNetworkOrSandboxTools() {
    var store = mock(CapabilityStore.class);
    var connections =
        mock(com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections.class);
    var skills = mock(AgentSkills.class);
    when(skills.freezeForTask(eq("owner"), any())).thenReturn(List.of());
    var admission =
        new CapabilityAdmission(
            store,
            mock(SandboxAvailability.class),
            skills,
            connections,
            mock(ObjectProvider.class));
    admission.freeze(
        new SessionReference("owner", "session"),
        "task",
        ExecutionInputs.empty(),
        null,
        List.of(),
        List.of(),
        null,
        false);
    verify(connections)
        .freeze(
            "owner",
            "task",
            com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.E2B);
    verify(connections)
        .freeze(
            "owner",
            "task",
            com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.TAVILY);
    ArgumentCaptor<CapabilitySnapshot> captured = ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store).insert(eq("owner"), captured.capture());
    assertThat(captured.getValue().sandboxEnabled()).isFalse();
    assertThat(captured.getValue().toolNames())
        .contains("memory_save", "memory_correct", "memory_forget", "recall_episodes")
        .doesNotContain("execute", "tavily_search", "tavily_research");
  }

  @Test
  void sandboxWithoutSkillsDoesNotExposeSkillLoader() {
    CapabilityStore store = mock(CapabilityStore.class);
    SandboxAvailability sandbox = mock(SandboxAvailability.class);
    when(sandbox.available("owner")).thenReturn(true);
    var skills = mock(AgentSkills.class);
    when(skills.freezeForTask(eq("owner"), any())).thenReturn(List.of());
    CapabilityAdmission admission =
        new CapabilityAdmission(
            store,
            sandbox,
            skills,
            com.donts.backend.agent.ToolServiceFixtures.connections(),
            mock(ObjectProvider.class));
    admission.freeze(
        new SessionReference("owner", "session"),
        "task",
        ExecutionInputs.empty(),
        "template",
        List.of(),
        List.of(),
        null,
        false);
    ArgumentCaptor<CapabilitySnapshot> captured = ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store).insert(eq("owner"), captured.capture());
    assertThat(captured.getValue().toolNames())
        .contains("execute", "open_reference")
        .doesNotContain("load_skill_through_path");
    var snapshot = captured.getValue();
    assertThat(snapshot.schemaVersion()).isEqualTo(CapabilitySnapshot.CURRENT_SCHEMA_VERSION);
    assertThat(snapshot.toolNames()).contains("revise_document_candidate");
    assertThat(snapshot.toolNames()).contains("discard_document_candidate");
    assertThat(snapshot.toolNames()).contains("read_execution_result");
    var oldSnapshot = new java.util.HashSet<>(snapshot.toolNames());
    oldSnapshot.remove("read_execution_result");
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(oldSnapshot).build()))
        .isInstanceOf(IllegalStateException.class);
    var inFlightNames = new java.util.HashSet<>(snapshot.toolNames());
    inFlightNames.remove("discard_document_candidate");
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(inFlightNames).build()))
        .isInstanceOf(IllegalStateException.class);
    assertThatCode(() -> TaskToolCatalog.expected(snapshot)).doesNotThrowAnyException();
    var legacyNames = new java.util.HashSet<>(snapshot.toolNames());
    legacyNames.remove("revise_document_candidate");
    legacyNames.remove("discard_document_candidate");
    legacyNames.remove("read_execution_result");
    assertThatThrownBy(() -> snapshot.toBuilder().schemaVersion(1).toolNames(legacyNames).build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(legacyNames).build()))
        .isInstanceOf(IllegalStateException.class);
    var missing = new java.util.HashSet<>(snapshot.toolNames());
    missing.remove("search_knowledge");
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(missing).build()))
        .isInstanceOf(IllegalStateException.class);
    var extra = new java.util.HashSet<>(snapshot.toolNames());
    extra.add("shell");
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(extra).build()))
        .isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(
            () ->
                TaskToolCatalog.expected(
                    snapshot.toBuilder().askToolNames(java.util.Set.of()).build()))
        .isInstanceOf(IllegalStateException.class);
  }
}
