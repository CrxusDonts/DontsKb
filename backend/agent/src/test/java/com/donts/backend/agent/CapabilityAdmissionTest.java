package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.codeskill.port.CodeSkillStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.TaskToolCatalog;
import com.donts.backend.agent.infrastructure.persistence.task.CapabilityAdmission;
import com.donts.backend.agent.infrastructure.persistence.task.CapabilityMapper;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class CapabilityAdmissionTest {
  @Test
  void unconfiguredProvidersAreFrozenForTheOwnerAndDoNotExposeNetworkOrSandboxTools() {
    var mapper = mock(CapabilityMapper.class);
    var store = mock(CapabilityStore.class);
    var connections =
        mock(com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections.class);
    var admission =
        new CapabilityAdmission(
            mapper,
            store,
            mock(SandboxAvailability.class),
            mock(CodeSkillStore.class),
            connections,
            mock(ObjectProvider.class));
    admission.freeze(
        new SessionReference("owner", "session"),
        "task",
        TaskKind.AGENT,
        ExecutionInputs.empty(),
        null);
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
        .doesNotContain("execute", "tavily_search", "tavily_research");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.EnumSource(
      value = TaskKind.class,
      names = {"ANSWER", "RESEARCH", "EDIT", "COLLECT", "ACTION"})
  void historicalKindsCannotBeAdmitted(TaskKind kind) {
    CapabilityStore store = mock(CapabilityStore.class);
    CapabilityAdmission admission =
        new CapabilityAdmission(
            mock(CapabilityMapper.class),
            store,
            mock(SandboxAvailability.class),
            mock(CodeSkillStore.class),
            com.donts.backend.agent.ToolServiceFixtures.connections(),
            mock(ObjectProvider.class));
    assertThatThrownBy(
            () ->
                admission.freeze(
                    new SessionReference("owner", "session"),
                    "task",
                    kind,
                    ExecutionInputs.empty(),
                    null))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verifyNoInteractions(store);
  }

  @Test
  void sandboxWithoutSkillsDoesNotExposeSkillLoader() {
    CapabilityMapper mapper = mock(CapabilityMapper.class);
    CapabilityStore store = mock(CapabilityStore.class);
    SandboxAvailability sandbox = mock(SandboxAvailability.class);
    when(sandbox.available("owner")).thenReturn(true);
    CapabilityAdmission admission =
        new CapabilityAdmission(
            mapper,
            store,
            sandbox,
            mock(CodeSkillStore.class),
            com.donts.backend.agent.ToolServiceFixtures.connections(),
            mock(ObjectProvider.class));
    admission.freeze(
        new SessionReference("owner", "session"),
        "task",
        TaskKind.AGENT,
        ExecutionInputs.empty(),
        "template");
    ArgumentCaptor<CapabilitySnapshot> captured = ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store).insert(eq("owner"), captured.capture());
    assertThat(captured.getValue().toolNames())
        .contains("execute")
        .doesNotContain("load_skill_through_path");
    var snapshot = captured.getValue();
    assertThat(snapshot.toolContractVersion()).isEqualTo(2);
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
    assertThatThrownBy(
            () -> snapshot.toBuilder().toolContractVersion(1).toolNames(legacyNames).build())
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
