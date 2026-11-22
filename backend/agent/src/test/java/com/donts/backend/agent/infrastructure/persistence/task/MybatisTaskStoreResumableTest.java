package com.donts.backend.agent.infrastructure.persistence.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationRow;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class MybatisTaskStoreResumableTest {
  private static TaskRow sandboxTask(String id, String temporaryObjectId) {
    TaskRow row = new TaskRow();
    row.setId(id);
    row.setConversationId("conv-1");
    row.setOwnerId("owner-1");
    row.setGoal("代码任务");
    row.setGoalRevision(1);
    row.setStatus("completed");
    row.setModelId("model");
    row.setKind("agent");
    row.setRequestedKind("agent");
    row.setPlan("");
    row.setSandboxJson(
        "{\"status\":\"closed\",\"outcome\":\"completed\",\"resumable\":false,\"executionStatus\":\"succeeded\"}");
    row.setSandboxTemporaryObjectId(temporaryObjectId);
    row.setCreatedAt(Instant.parse("2026-11-18T00:00:00Z"));
    row.setUpdatedAt(Instant.parse("2026-11-18T00:00:00Z"));
    return row;
  }

  private static ConversationRow conversationRow() {
    Instant now = Instant.parse("2026-11-18T00:00:00Z");
    return ConversationRow.builder()
        .id("conv-1")
        .title("对话")
        .sequence(2)
        .createdAt(now)
        .updatedAt(now)
        .attentionJson("[]")
        .build();
  }

  @SuppressWarnings("unchecked")
  @Test
  void snapshotBatchFiltersStoredTemporaryIdsAndMarksOnlyLiveCheckpointsResumable() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    AssetMaintenanceApi temporaryAssets = mock(AssetMaintenanceApi.class);
    ObjectProvider<AssetMaintenanceApi> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(temporaryAssets);

    TaskRow stored = sandboxTask("t1", "tmp-stored");
    TaskRow expired = sandboxTask("t2", "tmp-expired");
    TaskRow noCheckpoint = sandboxTask("t3", null);
    when(mapper.conversation("owner-1", "conv-1")).thenReturn(conversationRow());
    when(mapper.tasks("conv-1")).thenReturn(List.of(stored, expired, noCheckpoint));
    when(temporaryAssets.filterStoredTemporaryIds("owner-1", List.of("tmp-stored", "tmp-expired")))
        .thenReturn(Set.of("tmp-stored"));

    MybatisTaskStore store =
        new MybatisTaskStore(
            mapper, events, null, null, null, null, null, null, null, null, null, null, provider,
            null);
    ConversationSnapshot snapshot = store.snapshot("owner-1", "conv-1");

    assertThat(snapshot.tasks()).hasSize(3);
    assertThat(snapshot.tasks().get(0).sandbox().resumable()).isTrue();
    assertThat(snapshot.tasks().get(1).sandbox().resumable()).isFalse();
    assertThat(snapshot.tasks().get(2).sandbox().resumable()).isFalse();
    verify(temporaryAssets)
        .filterStoredTemporaryIds("owner-1", List.of("tmp-stored", "tmp-expired"));
  }

  @SuppressWarnings("unchecked")
  @Test
  void snapshotTreatsMissingAssetMaintenanceBeanAsNotResumable() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    ObjectProvider<AssetMaintenanceApi> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(null);

    TaskRow task = sandboxTask("t1", "tmp-stored");
    when(mapper.conversation("owner-1", "conv-1")).thenReturn(conversationRow());
    when(mapper.tasks("conv-1")).thenReturn(List.of(task));

    MybatisTaskStore store =
        new MybatisTaskStore(
            mapper, events, null, null, null, null, null, null, null, null, null, null, provider,
            null);
    ConversationSnapshot snapshot = store.snapshot("owner-1", "conv-1");

    assertThat(snapshot.tasks().getFirst().sandbox().resumable()).isFalse();
  }

  @Test
  void snapshotBatchesStreamMessagesAndUsesProjectedCurrentMessageId() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);

    TaskRow first = sandboxTask("t1", null);
    first.setGoalRevision(2);
    first.setCurrentMessageId("open-msg-1");
    TaskRow second = sandboxTask("t2", null);
    second.setGoalRevision(1);
    second.setCurrentMessageId(null);

    Instant now = Instant.parse("2026-11-18T00:00:00Z");
    ConversationRow conv =
        ConversationRow.builder()
            .id("conv-1")
            .title("对话")
            .sequence(12)
            .createdAt(now)
            .updatedAt(now)
            .attentionJson("[]")
            .build();
    when(mapper.conversation("owner-1", "conv-1")).thenReturn(conv);
    when(mapper.tasks("conv-1")).thenReturn(List.of(first, second));

    List<TaskStreamMessageRow> batched = new ArrayList<>();
    for (long ordinal = 1; ordinal <= 9; ordinal++) {
      batched.add(new TaskStreamMessageRow("t1", "m-" + ordinal, ordinal, "text-" + ordinal));
    }
    when(mapper.streamMessageFirstPages("owner-1", List.of("t1", "t2"), 12)).thenReturn(batched);

    MybatisTaskStore store =
        new MybatisTaskStore(
            mapper, events, null, null, null, null, null, null, null, null, null, null, null, null);
    ConversationSnapshot snapshot = store.snapshot("owner-1", "conv-1");

    assertThat(snapshot.tasks()).hasSize(2);
    assertThat(snapshot.tasks().get(0).currentMessageId()).isEqualTo("open-msg-1");
    StreamMessagePage firstPage = snapshot.tasks().get(0).messageHistory();
    assertThat(firstPage.snapshotSequence()).isEqualTo(12);
    assertThat(firstPage.items()).hasSize(8);
    assertThat(firstPage.items().getFirst().id()).isEqualTo("m-1");
    assertThat(firstPage.items().getLast().id()).isEqualTo("m-8");
    String expectedCursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString("t1.2.12.8".getBytes(StandardCharsets.UTF_8));
    assertThat(firstPage.nextCursor()).isEqualTo(expectedCursor);

    assertThat(snapshot.tasks().get(1).currentMessageId()).isNull();
    StreamMessagePage secondPage = snapshot.tasks().get(1).messageHistory();
    assertThat(secondPage.snapshotSequence()).isEqualTo(12);
    assertThat(secondPage.items()).isEmpty();
    assertThat(secondPage.nextCursor()).isNull();

    verify(mapper).streamMessageFirstPages("owner-1", List.of("t1", "t2"), 12);
    verify(mapper, never()).streamMessagePage(anyString(), anyString(), anyLong(), anyLong());
    verify(mapper, never()).openStreamMessageForGoal(anyString(), anyString(), anyLong());
  }

  @Test
  void eventsFirstSequenceMessagePageAndAdmittedUseLightweightConversationSequence() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisTaskStore store =
        new MybatisTaskStore(
            mapper, events, null, null, null, null, null, null, null, null, null, null, null, null);

    when(mapper.conversationSequence("owner-1", "conv-1")).thenReturn(5L);
    when(mapper.first("conv-1")).thenReturn(1L);
    when(mapper.events("conv-1", 5L)).thenReturn(List.of());
    when(mapper.duplicate("conv-1", "op-1")).thenReturn(null);

    TaskRow task = sandboxTask("t1", null);
    when(mapper.task("owner-1", "t1")).thenReturn(task);
    String cursor =
        Base64.getUrlEncoder()
            .withoutPadding()
            .encodeToString("t1.1.5.1".getBytes(StandardCharsets.UTF_8));
    when(mapper.streamMessagePage("owner-1", "t1", 5L, 1L)).thenReturn(List.of());

    assertThat(store.events("owner-1", "conv-1", 5L)).isEmpty();
    assertThat(store.firstSequence("owner-1", "conv-1")).isEqualTo(1L);
    assertThat(store.messagePage("owner-1", "t1", cursor).items()).isEmpty();
    assertThat(
            store.admitted(
                "owner-1",
                "conv-1",
                "op-1",
                "goal",
                TaskKind.AGENT,
                List.of(),
                ExecutionInputs.empty()))
        .isEmpty();

    when(mapper.conversationSequence("owner-1", "missing")).thenReturn(null);
    assertThatThrownBy(() -> store.firstSequence("owner-1", "missing"))
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);

    verify(mapper, never()).conversation(anyString(), anyString());
  }
}
