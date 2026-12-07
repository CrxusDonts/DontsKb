package com.donts.backend.agent.infrastructure.persistence.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.port.PreferenceAnalysisException;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.infrastructure.engine.memory.AgentPreferenceAnalyzer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.identity.api.OwnerLockApi;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import reactor.core.publisher.Flux;

class MemoryReviewPhaseSeparationTest {
  private static final String OWNER = "owner-phase";
  private static final String CONVERSATION = "conv-phase";
  private static final String TASK = "task-phase";
  private static final String MESSAGE = "msg-phase";
  private static final Instant NOW = Instant.parse("2026-12-07T12:00:00Z");

  private final MemoryReviewMapper mapper = mock(MemoryReviewMapper.class);
  private final OwnerLockApi ownerLocks = mock(OwnerLockApi.class);
  private final ConversationMapper conversations = mock(ConversationMapper.class);
  private final MemoryReviewQueue queue = new MemoryReviewQueue(mapper, ownerLocks, conversations);

  @Test
  void skipsReviewAndFinishesClaimImmediatelyWhenForegroundAlreadyMutatedMemory() {
    MemoryReviewClaim claim = new MemoryReviewClaim(OWNER, MESSAGE, "claim-token-1");
    MemoryReviewSource source =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId(MESSAGE)
            .createdAt(NOW)
            .content("记住我喜欢先列风险")
            .assistantContext("好的，已经记住你的周报偏好。")
            .build();
    when(mapper.lockClaim(claim)).thenReturn(true);
    when(mapper.source(claim)).thenReturn(source);
    when(mapper.taskAlreadyMutatedMemory(OWNER, TASK)).thenReturn(true);

    MemoryReviewSource loaded = queue.source(claim);

    assertThat(loaded).isNull();
    verify(mapper).finish(claim);
  }

  @Test
  void returnsSourceWithReadOnlyAssistantContextWhenTaskDidNotMutateMemory() {
    MemoryReviewClaim claim = new MemoryReviewClaim(OWNER, MESSAGE, "claim-token-2");
    MemoryReviewSource source =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId(MESSAGE)
            .createdAt(NOW)
            .content("以后技术文章别写套话")
            .assistantContext("明白，本轮已按更直接的技术口吻重写。")
            .build();
    when(mapper.lockClaim(claim)).thenReturn(true);
    when(mapper.source(claim)).thenReturn(source);
    when(mapper.taskAlreadyMutatedMemory(OWNER, TASK)).thenReturn(false);

    MemoryReviewSource loaded = queue.source(claim);

    assertThat(loaded).isEqualTo(source);
    assertThat(loaded.assistantContext()).isEqualTo("明白，本轮已按更直接的技术口吻重写。");
    verify(mapper, never()).finish(claim);
  }

  @Test
  void completeLocksConversationBeforeOwnerLockAndSkipsApplyIfForegroundMutatedDuringAnalysis() {
    MemoryReviewClaim claim = new MemoryReviewClaim(OWNER, MESSAGE, "claim-token-3");
    MemoryReviewSource original =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId(MESSAGE)
            .createdAt(NOW)
            .content("记住我写周报先列风险")
            .build();
    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);
    when(ownerLocks.lockOwner("agent.memory", OWNER)).thenReturn(true);
    when(mapper.lockClaim(claim)).thenReturn(true);
    when(mapper.taskAlreadyMutatedMemory(OWNER, TASK)).thenReturn(true);
    when(mapper.finish(claim)).thenReturn(1);

    AtomicBoolean applied = new AtomicBoolean(false);
    queue.complete(claim, original, () -> applied.set(true));

    assertThat(applied).isFalse();
    InOrder order = inOrder(conversations, ownerLocks, mapper);
    order.verify(conversations).lockConversation(OWNER, CONVERSATION);
    order.verify(ownerLocks).lockOwner("agent.memory", OWNER);
    order.verify(mapper).lockClaim(claim);
    order.verify(mapper).finish(claim);
  }

  @Test
  void analyzerPassesSanitizedBoundedAssistantContextAndEnforcesMaxTwoSuggestions() {
    TaskModelSelectionStore selections = mock(TaskModelSelectionStore.class);
    ModelProfiles profiles = mock(ModelProfiles.class);
    AgentModelFactory factory = mock(AgentModelFactory.class);
    Model model = mock(Model.class);
    AgentPreferenceAnalyzer analyzer =
        new AgentPreferenceAnalyzer(
            selections, profiles, factory, new AgentModelGate(), AgentTracer.noop());

    ModelSelection selection = new ModelSelection("personal", "prof-1", "v1", 1L, 1);
    when(selections.usedSelection(OWNER, CONVERSATION, TASK, MESSAGE))
        .thenReturn(Optional.of(selection));
    when(profiles.resolveForDispatch(OWNER, selection))
        .thenReturn(new ModelView("prof-1", "model", "v1", true, "responses"));
    when(profiles.optionsForDispatch(OWNER, selection))
        .thenReturn(new ModelExecutionOptions(null, 4096, 60));
    when(factory.create(eq(OWNER), eq("v1"), any())).thenReturn(model);

    String longAssistantContext = "助手摘要说明：已按直接结论风格重写。\napi_key=sk-secret-value\n" + "文".repeat(700);
    MemoryReviewSource source =
        MemoryReviewSource.builder()
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .taskId(TASK)
            .messageId(MESSAGE)
            .createdAt(NOW)
            .content("对，以后写技术文章都保持这种直接给结论的风格。")
            .assistantContext(longAssistantContext)
            .build();

    ArgumentCaptor<List<Msg>> messagesCaptor = ArgumentCaptor.captor();
    ChatResponse okReply =
        new ChatResponse(
            "resp-1",
            List.of(TextBlock.builder().text("{\"suggestions\":[]}").build()),
            null,
            Map.of(),
            "completed");
    when(model.stream(messagesCaptor.capture(), eq(List.of()), isNull()))
        .thenReturn(Flux.just(okReply));

    assertThat(analyzer.analyze(source, source.content(), List.of(), List.of())).isEmpty();

    String systemPrompt = messagesCaptor.getValue().getFirst().getTextContent();
    String userPayload = messagesCaptor.getValue().getLast().getTextContent();
    assertThat(systemPrompt)
        .contains("preference_analysis_v2")
        .contains("最多 2 项")
        .contains("assistantContext")
        .contains("合并凝练为");
    assertThat(userPayload)
        .contains("assistantContext")
        .contains("助手摘要说明：已按直接结论风格重写。")
        .doesNotContain("sk-secret-value");

    String threeSuggestions =
        """
        {"suggestions":[
          {"action":"SAVE","memoryId":null,"revision":null,"evidence":{"topic":"规则一","scope":null,"assertion":"规则正文一"}},
          {"action":"SAVE","memoryId":null,"revision":null,"evidence":{"topic":"规则二","scope":null,"assertion":"规则正文二"}},
          {"action":"SAVE","memoryId":null,"revision":null,"evidence":{"topic":"规则三","scope":null,"assertion":"规则正文三"}}
        ]}
        """;
    ChatResponse tooManyReply =
        new ChatResponse(
            "resp-2",
            List.of(TextBlock.builder().text(threeSuggestions).build()),
            null,
            Map.of(),
            "completed");
    when(model.stream(any(), eq(List.of()), isNull())).thenReturn(Flux.just(tooManyReply));

    assertThatThrownBy(() -> analyzer.analyze(source, source.content(), List.of(), List.of()))
        .isInstanceOfSatisfying(
            PreferenceAnalysisException.class,
            failure ->
                assertThat(failure.reason())
                    .isEqualTo(PreferenceAnalysisException.Reason.MODEL_FAILED));
  }
}
