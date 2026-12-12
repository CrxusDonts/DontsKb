package com.donts.backend.agent.infrastructure.engine.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.PreferenceConsolidation;
import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.dto.SemanticDuplicateMatch;
import com.donts.backend.agent.application.memory.port.PersonalMemorySemanticGuard;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.memory.port.PreferenceAnalyzer;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class MemoryToolAndConsolidationTest {
  private static final String OWNER = UUID.randomUUID().toString();
  private static final String CONVERSATION = UUID.randomUUID().toString();
  private static final String TASK = UUID.randomUUID().toString();

  @Test
  void memoryRejectsParametersFromAnotherAction() {
    var schema =
        new MemoryToolHandler(mock(PersonalMemoryStore.class), mock(EpisodeMemorySearch.class))
            .inputSchema(false);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "list", "assertion", "不能混用写入参数")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("assertion");
    assertThatThrownBy(
            () ->
                schema.decode(
                    Map.of("action", "forget", "id", OWNER, "revision", 1, "assertion", "保留这条")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("assertion");
    assertThatThrownBy(
            () ->
                schema.decode(
                    Map.of("action", "save", "topic", "周报", "assertion", "先写风险", "id", OWNER)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("id");
    assertThatThrownBy(
            () -> schema.decode(Map.of("action", "correct", "id", OWNER, "assertion", "先写风险")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("revision");
  }

  @Test
  void memoryKeepsExactRevisionsAndChecksUnicodeAndPaginationBounds() {
    var schema =
        new MemoryToolHandler(mock(PersonalMemoryStore.class), mock(EpisodeMemorySearch.class))
            .inputSchema(false);
    var correction =
        schema.decode(
            Map.of(
                "action",
                "correct",
                "id",
                OWNER,
                "revision",
                Long.MAX_VALUE,
                "assertion",
                "先写风险",
                "topic",
                "📋报"));
    assertThat(correction.evidence().topic()).isEqualTo("📋报");
    assertThat(correction.revision()).isEqualTo(Long.MAX_VALUE);
    var forget = schema.decode(Map.of("action", "forget", "id", OWNER, "revision", 2));
    assertThat(forget.id()).isEqualTo(OWNER);
    assertThat(forget.evidence()).isNull();
    assertThatThrownBy(
            () -> schema.decode(Map.of("action", "forget", "id", OWNER, "revision", 1.2)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> schema.decode(Map.of("action", "save", "topic", " 📋 ", "assertion", "每周复盘")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                schema.decode(
                    Map.of("action", "recall", "queries", List.of("权衡", "x".repeat(257)))))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> schema.decode(Map.of("action", "recall", "queries", List.of(), "recentDays", 7)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "list", "offset", 10_001)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "list", "limit", 101)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(schema.decode(Map.of("action", "list")).limit()).isEqualTo(50);
  }

  @Test
  void foregroundSaveRejectsSemanticNearDuplicateWithExistingIdRevisionTopicAndExcerpt() {
    PersonalMemoryStore store = mock(PersonalMemoryStore.class);
    EpisodeMemorySearch episodes = mock(EpisodeMemorySearch.class);
    PersonalMemorySemanticGuard semanticGuard = mock(PersonalMemorySemanticGuard.class);
    MemoryToolHandler handler = new MemoryToolHandler(store, episodes, semanticGuard);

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
    ToolCall call =
        ToolCall.builder()
            .lease(lease)
            .callId("call-save-dup")
            .toolName("memory")
            .inputHash("hash")
            .active(() -> true)
            .build();

    MemoryToolHandler.Input input =
        handler
            .inputSchema(false)
            .decode(
                Map.of("action", "save", "topic", "技术博客文风", "assertion", "技术博客开头直接给结论，不要堆叠背景废话。"));
    String existingId = UUID.randomUUID().toString();
    when(semanticGuard.findNearDuplicate(OWNER, input.evidence()))
        .thenReturn(
            Optional.of(
                new SemanticDuplicateMatch(existingId, 4L, "写作风格", null, "写技术文章先给核心结论，去除冗长铺垫。")));

    ToolOutcome<Object> outcome = handler.invoke(input, call);

    assertThat(outcome).isInstanceOf(ToolOutcome.Failed.class);
    ToolOutcome.Failed<Object> failed = (ToolOutcome.Failed<Object>) outcome;
    assertThat(failed.category()).isEqualTo(ToolFailureCategory.INVALID_ARGUMENTS);
    assertThat(failed.code()).isEqualTo("memory_semantic_duplicate");
    assertThat(failed.retryable()).isTrue();
    assertThat(failed.diagnostic()).contains(existingId, "revision=4", "topic=写作风格", "写技术文章先给核心结论");
    assertThat(failed.suggestedAction()).contains("action=\"correct\"", existingId, "revision=4");
    verify(store, never()).observeReceipt(any(), any());
  }

  @Test
  void foregroundSaveProceedsWhenSemanticGuardFindsNoDuplicate() {
    PersonalMemoryStore store = mock(PersonalMemoryStore.class);
    EpisodeMemorySearch episodes = mock(EpisodeMemorySearch.class);
    PersonalMemorySemanticGuard semanticGuard = mock(PersonalMemorySemanticGuard.class);
    MemoryToolHandler handler = new MemoryToolHandler(store, episodes, semanticGuard);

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
    ToolCall call =
        ToolCall.builder()
            .lease(lease)
            .callId("call-save-ok")
            .toolName("memory")
            .inputHash("hash")
            .active(() -> true)
            .build();

    MemoryToolHandler.Input input =
        handler
            .inputSchema(false)
            .decode(Map.of("action", "save", "topic", "周报", "assertion", "周报先列风险再列进展。"));
    String newId = UUID.randomUUID().toString();
    when(semanticGuard.findNearDuplicate(OWNER, input.evidence())).thenReturn(Optional.empty());
    when(store.observeReceipt(lease, input.evidence()))
        .thenReturn(PreferenceReceipt.saved(newId, 1L, "已保存长期记忆并立即生效。"));

    ToolOutcome<Object> outcome = handler.invoke(input, call);

    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    verify(store).observeReceipt(lease, input.evidence());
  }

  @Test
  void backgroundConsolidationFiltersSemanticDuplicatesForSaveAndObserveOnly() {
    PreferenceAnalyzer analyzer = mock(PreferenceAnalyzer.class);
    PreferenceReviewStore reviewStore = mock(PreferenceReviewStore.class);
    PersonalMemorySemanticGuard semanticGuard = mock(PersonalMemorySemanticGuard.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<PersonalMemorySemanticGuard> guardProvider = mock(ObjectProvider.class);
    when(guardProvider.getIfAvailable()).thenReturn(semanticGuard);
    PreferenceConsolidation consolidation =
        new PreferenceConsolidation(analyzer, reviewStore, guardProvider);

    String existingId = UUID.randomUUID().toString();
    MemoryReviewSource source =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId("msg-1")
            .createdAt(Instant.parse("2026-12-07T12:00:00Z"))
            .content("以后周报先列风险，同时把旧的博客风格改短一点。")
            .build();
    PreferenceReviewSnapshot snapshot =
        new PreferenceReviewSnapshot(
            List.of(new PreferenceCandidate(existingId, 2L, "博客", null, "旧规则")), List.of());
    when(reviewStore.snapshot(OWNER)).thenReturn(snapshot);

    PreferenceEvidence dupSave = new PreferenceEvidence("周报顺序", null, "周报先列风险。", null);
    PreferenceEvidence dupObserve = new PreferenceEvidence("表达偏好", null, "喜欢简短直接的表达。", null);
    PreferenceEvidence correctEvidence = new PreferenceEvidence("博客", null, "博客每段不超过三行。", null);
    PreferenceSuggestion saveSuggestion =
        new PreferenceSuggestion(PreferenceSuggestion.Action.SAVE, null, null, dupSave);
    PreferenceSuggestion observeSuggestion =
        new PreferenceSuggestion(PreferenceSuggestion.Action.OBSERVE, null, null, dupObserve);
    PreferenceSuggestion correctSuggestion =
        new PreferenceSuggestion(
            PreferenceSuggestion.Action.CORRECT, existingId, 2L, correctEvidence);

    when(analyzer.analyze(eq(source), any(), eq(snapshot.active()), eq(snapshot.pending())))
        .thenReturn(List.of(saveSuggestion, observeSuggestion, correctSuggestion));
    when(semanticGuard.findNearDuplicate(OWNER, dupSave))
        .thenReturn(
            Optional.of(new SemanticDuplicateMatch("other-1", 1L, "周报", null, "周报优先列出风险项。")));
    when(semanticGuard.findNearDuplicate(OWNER, dupObserve))
        .thenReturn(
            Optional.of(new SemanticDuplicateMatch("other-2", 1L, "表达", null, "行文保持简短直接。")));

    Runnable apply = consolidation.prepare(source);
    apply.run();

    @SuppressWarnings("unchecked")
    ArgumentCaptor<List<PreferenceSuggestion>> appliedCaptor = ArgumentCaptor.forClass(List.class);
    verify(reviewStore).apply(eq(source), eq(snapshot), appliedCaptor.capture());
    assertThat(appliedCaptor.getValue()).containsExactly(correctSuggestion);
    verify(semanticGuard, never()).findNearDuplicate(OWNER, correctEvidence);
  }
}
