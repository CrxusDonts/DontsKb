package com.donts.backend.agent.infrastructure.persistence.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationRow;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import java.time.Instant;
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
            mapper, events, null, null, null, null, null, null, null, null, null, null, provider);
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
            mapper, events, null, null, null, null, null, null, null, null, null, null, provider);
    ConversationSnapshot snapshot = store.snapshot("owner-1", "conv-1");

    assertThat(snapshot.tasks().getFirst().sandbox().resumable()).isFalse();
  }
}
