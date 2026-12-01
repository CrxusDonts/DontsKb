package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.domain.task.model.ConversationDigest;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ContextInjectionTest {
  private static AgentScopeEngine engine(UnifiedHarnessTest fixture, AgentStateStore checkpoint) {
    return new AgentScopeEngine(
        mock(PersonalMemoryStore.class),
        fixture.knowledge,
        fixture.mcp,
        fixture.action,
        fixture.readTools,
        fixture.documentCandidates,
        ArtifactFixtures.tools(),
        fixture.capture,
        fixture.tavily,
        new ApprovalResumption(
            mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
        checkpoint,
        fixture.fence,
        fixture.budgets,
        fixture.streams,
        fixture.history,
        fixture.materialStore,
        Schedulers.immediate(),
        mock(AgentModelFactory.class),
        mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
        mock(com.donts.backend.agent.application.model.TaskModelSelections.class),
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
        null,
        null,
        null,
        null,
        CurrentEngineFixtures.emptyDispatcher(),
        CurrentEngineFixtures.emptyBridge(),
        mock(com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages.class),
        null);
  }

  private static List<VisibleWorkRef> visibleRefs() {
    return List.of(
        VisibleWorkRef.builder()
            .handle("d1")
            .ref(new DocumentRef("doc", 7L))
            .title("真实文章")
            .versionLabel("r7")
            .sourceTaskId("old")
            .goalRevision(1)
            .touchedAt(Instant.EPOCH)
            .build());
  }

  @Test
  void injectsFrozenFactsAndRealIncompleteHistoryAsDataBeforeTheCurrentGoal() throws Exception {
    var fixture = new UnifiedHarnessTest();
    var history =
        new HistoryWindow(
            List.of(new ConversationExchange("old", "上次问题", "已停止解释", "blocked", "实际原因")),
            3,
            List.of(
                new ConversationDigest(
                    new TaskRef("earlier", 2), "周报归档", "completed", null, List.of("旧图表"))));
    RunInput runInput =
        RunInput.builder()
            .lease(fixture.lease)
            .goal("精简刚才那篇")
            .modelId("m")
            .modelVersion("v")
            .history(history)
            .visibleRefs(visibleRefs())
            .previousOutput("")
            .policy(fixture.policy)
            .capabilities(fixture.currentSnapshot())
            .build();
    var engine = engine(fixture, new InMemoryAgentStateStore());
    var method =
        AgentScopeEngine.class.getDeclaredMethod(
            "initialInput", RunInput.class, DemandSandbox.class);
    method.setAccessible(true);
    @SuppressWarnings("unchecked")
    List<Msg> input = (List<Msg>) method.invoke(engine, runInput, null);
    assertThat(input.getLast().getTextContent()).isEqualTo("精简刚才那篇");
    assertThat(input.getFirst().getTextContent())
        .contains("history_recap", "earlier", "周报归档", "旧图表", "open_reference");
    assertThat(input.get(1).getTextContent()).isEqualTo("上次问题");
    assertThat(input)
        .filteredOn(message -> message.getRole() == MsgRole.USER)
        .extracting(Msg::getTextContent)
        .anySatisfy(text -> assertThat(text).contains("真实文章", "d1", "doc", "7"));
    assertThat(input)
        .extracting(Msg::getTextContent)
        .anySatisfy(text -> assertThat(text).contains("blocked", "实际原因"));
    assertThat(input)
        .extracting(Msg::getTextContent)
        .anySatisfy(text -> assertThat(text).contains("省略", "3"));
  }

  @Test
  void checkpointResumeDoesNotReinjectHistoryOrWorkingSet() throws Exception {
    var fixture = new UnifiedHarnessTest();
    var history =
        new HistoryWindow(
            List.of(new ConversationExchange("old", "上次问题", "已停止解释", "blocked", "实际原因")),
            3,
            List.of(
                new ConversationDigest(
                    new TaskRef("earlier", 2), "周报归档", "completed", null, List.of("旧图表"))));
    RunInput runInput =
        RunInput.builder()
            .lease(fixture.lease)
            .goal("精简刚才那篇")
            .modelId("m")
            .modelVersion("v")
            .history(history)
            .visibleRefs(visibleRefs())
            .previousOutput("")
            .policy(fixture.policy)
            .capabilities(fixture.currentSnapshot())
            .build();
    var checkpoint = mock(AgentStateStore.class);
    when(checkpoint.exists(anyString(), anyString())).thenReturn(true);
    var engine = engine(fixture, checkpoint);
    var method =
        AgentScopeEngine.class.getDeclaredMethod(
            "initialInput", RunInput.class, DemandSandbox.class);
    method.setAccessible(true);
    @SuppressWarnings("unchecked")
    List<Msg> input = (List<Msg>) method.invoke(engine, runInput, null);
    assertThat(input).extracting(Msg::getTextContent).containsExactly("精简刚才那篇");
  }
}
