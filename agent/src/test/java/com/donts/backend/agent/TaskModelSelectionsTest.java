package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class TaskModelSelectionsTest {
  @Test
  void changeUsesConversationRevisionAndRejectsStaleSelection() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    when(store.lock("owner", "conversation")).thenReturn(true);
    when(store.current("owner", "conversation"))
        .thenReturn(
            Optional.of(
                new ConversationModelSelection(
                    3, new ModelSelection("personal", "a", "va", 1L, 4))));
    var command =
        new ModelSelectionCommand(
            "00000000-0000-4000-8000-000000000001",
            2L,
            new ModelSelection("personal", "b", "vb", 1L, 4));
    var service =
        new TaskModelSelections(
            store,
            profiles,
            mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class),
            activeIdentity());
    assertThatThrownBy(() -> service.change("owner", "conversation", command))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(store, never()).save(anyString(), anyString(), any());
  }

  @Test
  void exactReplayDoesNotOverwriteANewerChoice() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var chosen = new ModelSelection("personal", "b", "vb", 1L, 4);
    var command = new ModelSelectionCommand("00000000-0000-4000-8000-000000000001", 0L, chosen);
    when(store.lock("owner", "conversation")).thenReturn(true);
    var service =
        new TaskModelSelections(
            store,
            profiles,
            mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class),
            activeIdentity());
    var result = service.change("owner", "conversation", command);
    var captured = org.mockito.ArgumentCaptor.forClass(ModelSelectionReceipt.class);
    verify(store)
        .record(eq("owner"), eq("conversation"), eq(command.operationId()), captured.capture());
    when(store.operation("owner", "conversation", command.operationId()))
        .thenReturn(Optional.of(captured.getValue()));
    when(store.current("owner", "conversation"))
        .thenReturn(Optional.of(new ConversationModelSelection(5, chosen)));
    assertThat(service.change("owner", "conversation", command)).isEqualTo(result);
    assertThatThrownBy(
            () ->
                service.change(
                    "owner",
                    "conversation",
                    new ModelSelectionCommand(
                        command.operationId(),
                        0L,
                        new ModelSelection("personal", "a", "va", 1L, 4))))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(store, times(1)).save(anyString(), anyString(), any());
    verify(profiles, times(1)).resolveForAdmission("owner", chosen);
  }

  @Test
  void requestBindingRejectsLostLeaseBeforeReserving() throws Exception {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .build();
    doThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.AGENT_LEASE_LOST))
        .when(tasks)
        .remaining(lease);
    var method =
        TaskModelSelections.class.getMethod(
            "beginRequest",
            com.donts.backend.agent.application.task.dto.ExecutionLease.class,
            String.class);
    assertThatThrownBy(() -> method.invoke(service, lease, "00000000-0000-4000-8000-000000000001"))
        .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
  }

  @Test
  void requestBindingFreezesLatestChoiceAndReplayCannotDispatchAgain() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .initialOptions(ModelExecutionOptions.defaults())
                    .build())
            .build();
    var selected = new ModelSelection("personal", "b", "vb", 1L, 4);
    var model = new ModelView("b", "B", "vb", true, "responses");
    when(store.current("owner", "conversation"))
        .thenReturn(Optional.of(new ConversationModelSelection(2, selected)));
    when(profiles.resolveForDispatch("owner", selected)).thenReturn(model);
    when(profiles.optionsForDispatch(eq("owner"), eq(selected)))
        .thenReturn(ModelExecutionOptions.defaults());
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    String request = "00000000-0000-4000-8000-000000000001";
    var binding = service.beginRequest(lease, request);
    assertThat(binding.model()).isEqualTo(model);
    assertThat(binding.selectionRevision()).isEqualTo(2);
    assertThat(binding.dispatchAllowed()).isTrue();
    when(store.binding(request)).thenReturn(Optional.of(binding));
    assertThat(service.beginRequest(lease, request).dispatchAllowed()).isFalse();
    verify(tasks, times(1))
        .reserveModel(lease, request, ModelExecutionOptions.defaults().maxOutputTokens());
    verify(store, times(1)).insertBinding(binding);
  }

  @Test
  void requestWithImagesStopsBeforeReservationWhenCapabilityIsUnknown() throws Exception {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .build();
    var selected = new ModelSelection("personal", "b", "vb", 1L, 4);
    when(store.current("owner", "conversation"))
        .thenReturn(Optional.of(new ConversationModelSelection(2, selected)));
    when(profiles.resolveForDispatch("owner", selected))
        .thenReturn(new ModelView("b", "B", "vb", true, "responses"));
    var method =
        TaskModelSelections.class.getMethod(
            "beginRequest",
            com.donts.backend.agent.application.task.dto.ExecutionLease.class,
            String.class,
            boolean.class);
    assertThatThrownBy(
            () -> method.invoke(service, lease, "00000000-0000-4000-8000-000000000001", true))
        .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
  }

  @Test
  void admissionUsesCurrentConversationChoiceInsteadOfStaleAccountDefault() throws Exception {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var identity = mock(com.donts.backend.identity.api.ExecutionIdentity.class);
    var session =
        new com.donts.backend.identity.api.ExecutionIdentity.SessionReference("owner", "device");
    when(identity.isActive(session)).thenReturn(true);
    var service =
        new TaskModelSelections(
            store,
            profiles,
            mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class),
            identity);
    when(store.lock("owner", "conversation")).thenReturn(true);
    var choice = new ModelSelection("personal", "b", "vb", 1L, 4);
    when(store.current("owner", "conversation"))
        .thenReturn(Optional.of(new ConversationModelSelection(2, choice)));
    var model = new ModelView("b", "B", "vb", true, "responses");
    when(profiles.resolveForDispatch("owner", choice)).thenReturn(model);
    assertThat(service.admitForSession(session, "conversation")).isEqualTo(model);
    verify(store, never()).save(anyString(), anyString(), any());
  }

  @Test
  void revokedDeviceIsRejectedAfterLeaseLockBeforeReservation() throws Exception {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var identity = mock(com.donts.backend.identity.api.ExecutionIdentity.class);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .sessionDigest("digest")
            .conversationId("conversation")
            .build();
    var service =
        TaskModelSelections.class
            .getConstructor(
                TaskModelSelectionStore.class,
                ModelProfiles.class,
                com.donts.backend.agent.application.task.port.TaskExecutionStore.class,
                com.donts.backend.identity.api.ExecutionIdentity.class)
            .newInstance(store, profiles, tasks, identity);
    when(identity.isActive(any())).thenReturn(false);
    assertThatThrownBy(() -> service.beginRequest(lease, "00000000-0000-4000-8000-000000000001"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    var order = inOrder(tasks, identity);
    order.verify(tasks).remaining(lease);
    order
        .verify(identity)
        .isActive(
            new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(
                "owner", "digest"));
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
  }

  @Test
  void legacyUnknownVisionAlsoRejectsImagesBeforeReservation() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .modelId("old")
            .modelVersion("version")
            .build();
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    assertThatThrownBy(
            () -> service.beginRequest(lease, "00000000-0000-4000-8000-000000000001", true))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
  }

  @Test
  void settlementUsesKnownTotalsAndDoesNotConsumeCacheCreationPlaceholder() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .build();
    var usage =
        io.agentscope.core.model.ChatUsage.builder()
            .inputTokens(11)
            .outputTokens(13)
            .cachedTokens(4)
            .build();
    service.settle(lease, "request", usage);
    verify(tasks).settleModel(lease, "request", 11, 13, 4);
    verifyNoMoreInteractions(tasks);
  }

  @Test
  void missingPersistedSelectionCannotResumeWithRetiredBinding() {
    var store = mock(TaskModelSelectionStore.class);
    when(store.lock("owner", "conversation")).thenReturn(true);
    when(store.current("owner", "conversation")).thenReturn(Optional.empty());
    var service =
        new TaskModelSelections(
            store,
            mock(ModelProfiles.class),
            mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class),
            activeIdentity());
    assertThatThrownBy(() -> service.existingBinding("owner", "conversation"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void missingSelectionCannotDispatchAnOldLeaseModel() {
    var store = mock(TaskModelSelectionStore.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .modelId("old")
            .modelVersion("old")
            .build();
    when(store.current("owner", "conversation")).thenReturn(Optional.empty());
    var service =
        new TaskModelSelections(store, mock(ModelProfiles.class), tasks, activeIdentity());
    assertThatThrownBy(() -> service.beginRequest(lease, "00000000-0000-4000-8000-000000000001"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
    verify(store, never()).insertBinding(any());
  }

  @Test
  void executionDependenciesCannotBeAbsent() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    var identity = mock(com.donts.backend.identity.api.ExecutionIdentity.class);
    assertThatNullPointerException()
        .isThrownBy(() -> new TaskModelSelections(store, profiles, tasks, null));
    assertThatNullPointerException()
        .isThrownBy(() -> new TaskModelSelections(store, profiles, null, identity));
  }

  private static com.donts.backend.identity.api.ExecutionIdentity activeIdentity() {
    var identity = mock(com.donts.backend.identity.api.ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    return identity;
  }

  @Test
  void clearedSelectionKeepsRevisionAndRequiresExplicitPersonalChoice() {
    var store = mock(TaskModelSelectionStore.class);
    var profiles = mock(ModelProfiles.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionStore.class);
    when(store.lock("owner", "conversation")).thenReturn(true);
    when(store.current("owner", "conversation"))
        .thenReturn(Optional.of(new ConversationModelSelection(5, null)));
    var service = new TaskModelSelections(store, profiles, tasks, activeIdentity());
    var session =
        new com.donts.backend.identity.api.ExecutionIdentity.SessionReference("owner", "session");
    assertThatThrownBy(() -> service.admitForSession(session, "conversation"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(profiles, never()).defaultSelection(anyString());
    var selected = new ModelSelection("personal", "profile", "version", 1L, 2);
    var changed =
        service.change(
            "owner",
            "conversation",
            new ModelSelectionCommand(java.util.UUID.randomUUID().toString(), 5L, selected));
    assertThat(changed.revision()).isEqualTo(6);
    assertThat(changed.selection()).isEqualTo(selected);
    verify(store).save("owner", "conversation", changed);
    assertThatThrownBy(
            () ->
                service.change(
                    "owner",
                    "conversation",
                    new ModelSelectionCommand(
                        java.util.UUID.randomUUID().toString(), 0L, selected)))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }
}
