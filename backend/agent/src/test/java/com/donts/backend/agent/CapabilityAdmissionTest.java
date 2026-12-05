package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.CapabilityAdmission;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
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
    var memoryStore = mock(PersonalMemoryStore.class);
    when(memoryStore.settings("owner")).thenReturn(new MemorySettings(true, 1L));
    @SuppressWarnings("unchecked")
    ObjectProvider<PersonalMemoryStore> memoryProvider = mock(ObjectProvider.class);
    when(memoryProvider.getIfAvailable()).thenReturn(memoryStore);
    @SuppressWarnings("unchecked")
    ObjectProvider<McpConnectionStore> mcpProvider = mock(ObjectProvider.class);
    var admission =
        new CapabilityAdmission(
            store,
            mock(SandboxAvailability.class),
            skills,
            connections,
            mock(ObjectProvider.class),
            memoryProvider,
            mcpProvider);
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
        .contains(AgentToolNames.MEMORY, AgentToolNames.SEARCH, AgentToolNames.READ_REF)
        .doesNotContain(
            AgentToolNames.EXECUTE,
            AgentToolNames.WEB_SEARCH,
            AgentToolNames.WEB_FETCH,
            AgentToolNames.MCP_DISCOVER,
            AgentToolNames.MCP_CALL);
  }

  @Test
  @SuppressWarnings("unchecked")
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
            mock(ObjectProvider.class),
            mock(ObjectProvider.class),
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
        .contains(AgentToolNames.EXECUTE, AgentToolNames.READ_REF)
        .doesNotContain(AgentToolNames.LOAD_SKILL);
    var snapshot = captured.getValue();
    assertThat(snapshot.schemaVersion()).isEqualTo(CapabilitySnapshot.CURRENT_SCHEMA_VERSION);
    assertThat(snapshot.toolNames())
        .contains(AgentToolNames.READ_DOC, AgentToolNames.WRITE_DOC, AgentToolNames.EDIT_DOC);
    assertThat(snapshot.toolNames())
        .doesNotContain("read_execution_result", "revise_document_candidate");
    var inFlightNames = new java.util.HashSet<>(snapshot.toolNames());
    inFlightNames.remove(AgentToolNames.READ_DOC);
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(inFlightNames).build()))
        .isInstanceOf(IllegalStateException.class);
    assertThatCode(() -> TaskToolCatalog.expected(snapshot)).doesNotThrowAnyException();
    var legacyNames = new java.util.HashSet<>(snapshot.toolNames());
    legacyNames.remove(AgentToolNames.READ_DOC);
    assertThatThrownBy(() -> snapshot.toBuilder().schemaVersion(1).toolNames(legacyNames).build())
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> TaskToolCatalog.expected(snapshot.toBuilder().toolNames(legacyNames).build()))
        .isInstanceOf(IllegalStateException.class);
    var missing = new java.util.HashSet<>(snapshot.toolNames());
    missing.remove(AgentToolNames.SEARCH);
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
