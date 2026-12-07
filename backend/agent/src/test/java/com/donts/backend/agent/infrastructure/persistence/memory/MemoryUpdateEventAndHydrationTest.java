package com.donts.backend.agent.infrastructure.persistence.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.ConversationReferences;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateEvent;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateItem;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.ConversationMemoryUpdateStore;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.OwnerLockApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class MemoryUpdateEventAndHydrationTest {
  private static final String OWNER = UUID.randomUUID().toString();
  private static final String CONVERSATION = UUID.randomUUID().toString();
  private static final String TASK = UUID.randomUUID().toString();
  private static final Instant NOW = Instant.parse("2026-12-07T15:30:00Z");
  private static final Clock FIXED_CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);

  @Test
  void foregroundToolMutationsEmitMemoryUpdatedEventsAndRestRevokeEmitsNothing() {
    PersonalMemoryMapper mapper = mock(PersonalMemoryMapper.class);
    ConversationMapper conversations = mock(ConversationMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    ConversationEvents events = mock(ConversationEvents.class);
    PersonalMemoryEventPublisher publisher =
        new PersonalMemoryEventPublisher(events, conversations, FIXED_CLOCK);
    MybatisPersonalMemoryStore store =
        new MybatisPersonalMemoryStore(mapper, conversations, ownerLocks, null, publisher);

    RunLease lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .runId(UUID.randomUUID().toString())
            .fencing(1L)
            .goalRevision(1L)
            .sessionDigest("digest")
            .build();
    MemoryEvidenceSource source =
        MemoryEvidenceSource.builder()
            .id("msg-1")
            .content("以后周报先列风险")
            .createdAt(NOW)
            .independent(true)
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .userAuthored(true)
            .build();
    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);
    when(ownerLocks.lockOwner("agent.memory", OWNER)).thenReturn(true);
    when(mapper.lockActiveSource(lease)).thenReturn(source);

    // 1. save -> ACTION_SAVED
    PreferenceReceipt savedReceipt =
        store.observeReceipt(lease, new PreferenceEvidence("周报", "周报", "先列风险再列进展。", null));
    assertThat(savedReceipt.outcome()).isEqualTo(PreferenceOutcome.SAVED);

    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.forClass(EventPayload.class);
    verify(events)
        .append(
            eq(TASK),
            eq(CONVERSATION),
            eq(ConversationEventKind.MEMORY_UPDATED),
            payloadCaptor.capture());
    MemoryUpdateEvent savedEvent = payloadCaptor.getValue().memoryUpdate();
    assertThat(savedEvent.source()).isEqualTo(MemoryUpdateEvent.SOURCE_TOOL);
    assertThat(savedEvent.taskId()).isEqualTo(TASK);
    assertThat(savedEvent.occurredAt()).isEqualTo(NOW);
    assertThat(savedEvent.items())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.id()).isEqualTo(savedReceipt.memoryId());
              assertThat(item.topic()).isEqualTo("周报");
              assertThat(item.content()).isEqualTo("先列风险再列进展。");
              assertThat(item.revision()).isEqualTo(1L);
              assertThat(item.action()).isEqualTo(MemoryUpdateItem.ACTION_SAVED);
              assertThat(item.revoked()).isFalse();
            });

    // 2. correct -> ACTION_UPDATED
    String correctId = UUID.randomUUID().toString();
    PersonalMemory beforeCorrect =
        new PersonalMemory(
            correctId,
            "旧规则",
            CONVERSATION,
            1L,
            NOW.minusSeconds(60),
            NOW.minusSeconds(30),
            null,
            TASK,
            "周报");
    PersonalMemory afterCorrect =
        new PersonalMemory(
            correctId, "先列风险并附负责人。", CONVERSATION, 2L, NOW.minusSeconds(60), NOW, null, TASK, "周报");
    when(mapper.get(OWNER, correctId)).thenReturn(beforeCorrect, afterCorrect);
    when(mapper.evidenceAt(OWNER, correctId)).thenReturn(NOW.minusSeconds(30));
    when(mapper.preferenceTopic(OWNER, correctId)).thenReturn("周报");
    when(mapper.updatePreference(
            eq(source), eq(correctId), eq(1L), eq("先列风险并附负责人。"), any(), eq("周报"), eq("周报")))
        .thenReturn(1);

    PreferenceReceipt correctReceipt =
        store.correctReceipt(
            lease, correctId, 1L, new PreferenceEvidence("周报", "周报", "先列风险并附负责人。", null));
    assertThat(correctReceipt.outcome()).isEqualTo(PreferenceOutcome.SAVED);

    verify(events, times(2))
        .append(
            eq(TASK),
            eq(CONVERSATION),
            eq(ConversationEventKind.MEMORY_UPDATED),
            payloadCaptor.capture());
    MemoryUpdateEvent updatedEvent = payloadCaptor.getValue().memoryUpdate();
    assertThat(updatedEvent.items())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.id()).isEqualTo(correctId);
              assertThat(item.topic()).isEqualTo("周报");
              assertThat(item.content()).isEqualTo("先列风险并附负责人。");
              assertThat(item.revision()).isEqualTo(2L);
              assertThat(item.action()).isEqualTo(MemoryUpdateItem.ACTION_UPDATED);
              assertThat(item.revoked()).isFalse();
            });

    // 3. forget -> ACTION_FORGOTTEN with preserved topic read before revoke
    String targetId = UUID.randomUUID().toString();
    PersonalMemory existing =
        new PersonalMemory(
            targetId,
            "旧规则",
            CONVERSATION,
            2L,
            NOW.minusSeconds(60),
            NOW.minusSeconds(30),
            null,
            TASK,
            "周报");
    PersonalMemory revoked =
        new PersonalMemory(
            targetId, "", CONVERSATION, 3L, NOW.minusSeconds(60), NOW, NOW, null, null);
    when(mapper.get(OWNER, targetId)).thenReturn(existing, revoked);
    when(mapper.evidenceAt(OWNER, targetId)).thenReturn(NOW.minusSeconds(30));
    when(mapper.preferenceTopic(OWNER, targetId)).thenReturn("周报");
    when(mapper.revoke(OWNER, targetId, 2L, NOW)).thenReturn(1);

    PreferenceReceipt forgetReceipt = store.forgetReceipt(lease, targetId, 2L);
    assertThat(forgetReceipt.outcome()).isEqualTo(PreferenceOutcome.FORGOTTEN);

    verify(events, times(3))
        .append(
            eq(TASK),
            eq(CONVERSATION),
            eq(ConversationEventKind.MEMORY_UPDATED),
            payloadCaptor.capture());
    MemoryUpdateEvent forgetEvent = payloadCaptor.getValue().memoryUpdate();
    assertThat(forgetEvent.items())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.id()).isEqualTo(targetId);
              assertThat(item.topic()).isEqualTo("周报");
              assertThat(item.content()).isEmpty();
              assertThat(item.revision()).isEqualTo(3L);
              assertThat(item.action()).isEqualTo(MemoryUpdateItem.ACTION_FORGOTTEN);
              assertThat(item.revoked()).isTrue();
            });

    // 4. REST API revoke (no conversationId) succeeds without emitting any conversation event
    String restTargetId = UUID.randomUUID().toString();
    PersonalMemory restRevoked =
        new PersonalMemory(restTargetId, "", null, 2L, NOW.minusSeconds(60), NOW, NOW, null, null);
    when(mapper.revoke(OWNER, restTargetId, 1L, null)).thenReturn(1);
    when(mapper.get(OWNER, restTargetId)).thenReturn(restRevoked);
    PersonalMemory apiResult = store.revoke(OWNER, UUID.randomUUID().toString(), restTargetId, 1L);
    assertThat(apiResult.revision()).isEqualTo(2L);
    verify(events, times(3)).append(any(), any(), any(), any());
  }

  @Test
  void backgroundApplyBatchesActiveMutationsAndSkipsObservePendingItems() {
    PreferenceReviewMapper reviewMapper = mock(PreferenceReviewMapper.class);
    PersonalMemoryMapper memoryMapper = mock(PersonalMemoryMapper.class);
    ConversationMapper conversations = mock(ConversationMapper.class);
    OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
    ConversationEvents events = mock(ConversationEvents.class);
    PersonalMemoryEventPublisher publisher =
        new PersonalMemoryEventPublisher(events, conversations, FIXED_CLOCK);
    MybatisPersonalMemoryStore memoryStore =
        new MybatisPersonalMemoryStore(memoryMapper, conversations, ownerLocks, null, publisher);
    MybatisPreferenceReviewStore reviewStore =
        new MybatisPreferenceReviewStore(reviewMapper, memoryStore, publisher);

    String existingId = UUID.randomUUID().toString();
    String pendingKey = PreferenceValidator.preferenceKey("月报", "月报");
    PendingPreferenceCandidate pendingCandidate =
        new PendingPreferenceCandidate(pendingKey, "月报", "月报", "月报按时间排序");
    PreferenceCandidate activeCandidate =
        new PreferenceCandidate(existingId, 1L, "代码风格", null, "优先清晰命名");
    PreferenceReviewSnapshot snapshot =
        new PreferenceReviewSnapshot(List.of(activeCandidate), List.of(pendingCandidate));
    when(reviewMapper.active(OWNER)).thenReturn(snapshot.active());
    when(reviewMapper.pending(OWNER)).thenReturn(snapshot.pending());
    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);

    // Pure OBSERVE (new pending) must NOT emit any event
    MemoryReviewSource observeSource =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId("msg-obs")
            .createdAt(NOW)
            .content("我觉得长段落不太好看")
            .build();
    reviewStore.apply(
        observeSource,
        snapshot,
        List.of(
            new PreferenceSuggestion(
                PreferenceSuggestion.Action.OBSERVE,
                null,
                null,
                new PreferenceEvidence("段落长度", null, "避免过长段落。", null))));
    verifyNoInteractions(events);

    // Batched SAVE + CONFIRM emits ONE SOURCE_BACKGROUND event with saved + updated
    when(memoryMapper.pendingPreference(OWNER, pendingKey))
        .thenReturn(new PendingPreference("earlier-task", "hash", NOW.minusSeconds(120)));
    MemoryReviewSource batchSource =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId("msg-batch")
            .createdAt(NOW)
            .content("以后周报先列风险，月报也继续按时间排序。")
            .build();
    reviewStore.apply(
        batchSource,
        snapshot,
        List.of(
            new PreferenceSuggestion(
                PreferenceSuggestion.Action.SAVE,
                null,
                null,
                new PreferenceEvidence("周报", "周报", "先列风险。", null)),
            new PreferenceSuggestion(
                PreferenceSuggestion.Action.CONFIRM,
                pendingKey,
                null,
                new PreferenceEvidence("月报", "月报", "按时间排序。", null))));

    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.forClass(EventPayload.class);
    verify(events)
        .append(
            eq(TASK),
            eq(CONVERSATION),
            eq(ConversationEventKind.MEMORY_UPDATED),
            payloadCaptor.capture());
    MemoryUpdateEvent batchEvent = payloadCaptor.getValue().memoryUpdate();
    assertThat(batchEvent.source()).isEqualTo(MemoryUpdateEvent.SOURCE_BACKGROUND);
    assertThat(batchEvent.items())
        .extracting(MemoryUpdateItem::action)
        .containsExactly(MemoryUpdateItem.ACTION_SAVED, MemoryUpdateItem.ACTION_UPDATED);
  }

  @Test
  void hydrationMergesLiveRevokedStatusFromAgentMemoriesAndWiresIntoAgentServiceSnapshot() {
    ConversationMemoryUpdateMapper mapper = mock(ConversationMemoryUpdateMapper.class);
    MybatisConversationMemoryUpdateStore store = new MybatisConversationMemoryUpdateStore(mapper);

    String activeMemId = UUID.randomUUID().toString();
    String revokedMemId = UUID.randomUUID().toString();
    String missingMemId = UUID.randomUUID().toString();

    MemoryUpdateEvent rawEvent =
        MemoryUpdateEvent.builder()
            .taskId(TASK)
            .source(MemoryUpdateEvent.SOURCE_BACKGROUND)
            .items(
                List.of(
                    MemoryUpdateItem.builder()
                        .id(activeMemId)
                        .topic("写作")
                        .content("简洁直接")
                        .revision(1L)
                        .action(MemoryUpdateItem.ACTION_SAVED)
                        .revoked(false)
                        .build(),
                    MemoryUpdateItem.builder()
                        .id(revokedMemId)
                        .topic("周报")
                        .content("先列风险")
                        .revision(1L)
                        .action(MemoryUpdateItem.ACTION_SAVED)
                        .revoked(false)
                        .build(),
                    MemoryUpdateItem.builder()
                        .id(missingMemId)
                        .topic("已删除")
                        .content("旧规则")
                        .revision(1L)
                        .action(MemoryUpdateItem.ACTION_UPDATED)
                        .revoked(false)
                        .build()))
            .occurredAt(NOW)
            .build();
    EventPayload payload = EventPayload.builder().memoryUpdate(rawEvent).build();
    when(mapper.listRecentEvents(
            OWNER, CONVERSATION, MybatisConversationMemoryUpdateStore.MAX_EVENTS))
        .thenReturn(
            List.of(new MemoryUpdateEventRow("evt-1", TASK, 5L, JsonUtils.toJson(payload), NOW)));
    when(mapper.listMemoryStatuses(OWNER, List.of(activeMemId, revokedMemId, missingMemId)))
        .thenReturn(
            List.of(
                new MemoryStatusRow(activeMemId, "active", null),
                new MemoryStatusRow(revokedMemId, "revoked", NOW)));

    List<MemoryUpdateEvent> hydrated = store.listByConversation(OWNER, CONVERSATION);
    assertThat(hydrated).hasSize(1);
    assertThat(hydrated.getFirst().items())
        .extracting(MemoryUpdateItem::id, MemoryUpdateItem::revoked)
        .containsExactly(
            org.assertj.core.groups.Tuple.tuple(activeMemId, false),
            org.assertj.core.groups.Tuple.tuple(revokedMemId, true),
            org.assertj.core.groups.Tuple.tuple(missingMemId, true));

    // Verify AgentService.snapshot hydrates memoryUpdates via ObjectProvider
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission modelSelections = mock(SessionModelAdmission.class);
    when(identity.capture()).thenReturn(new SessionReference(OWNER, "digest"));
    ConversationView view =
        ConversationView.builder().id(CONVERSATION).title("测试会话").sequence(5L).build();
    ConversationSnapshot base =
        ConversationSnapshot.builder()
            .conversation(view)
            .messages(List.of())
            .tasks(List.of())
            .references(List.of())
            .sequence(5L)
            .build();
    when(conversations.snapshot(OWNER, CONVERSATION)).thenReturn(base);
    when(compactions.findLatest(OWNER, CONVERSATION)).thenReturn(Optional.empty());
    when(modelSelections.effectiveProfile(OWNER, CONVERSATION)).thenReturn(Optional.empty());

    @SuppressWarnings("unchecked")
    ObjectProvider<ConversationMemoryUpdateStore> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(store);

    AgentService service =
        new AgentService(
            identity,
            conversations,
            mock(TaskStore.class),
            mock(TaskStreamStore.class),
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            mock(ConversationReferences.class),
            mock(KnowledgeSearchApi.class),
            compactions,
            modelSelections,
            null,
            null,
            provider);

    ConversationSnapshot snapshot = service.snapshot(CONVERSATION);
    assertThat(snapshot.memoryUpdates()).isEqualTo(hydrated);
  }
}
