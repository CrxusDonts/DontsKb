package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.WorkingSetEntry;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.AgentScopeEngine;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.util.List;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ContextInjectionTest {
  @Test
  void injectsFrozenFactsAndRealIncompleteHistoryAsDataBeforeTheCurrentGoal() throws Exception {
    var fixture = new UnifiedHarnessTest();
    var facts =
        new ConversationContextSnapshot(
            List.of(
                WorkingSetEntry.builder()
                    .kind("document")
                    .objectId("doc")
                    .title("真实文章")
                    .revision(7L)
                    .taskId("old")
                    .goalRevision(1)
                    .build()),
            2,
            "数量上限");
    var history =
        new HistoryWindow(
            List.of(new ConversationExchange("old", "上次问题", "已停止解释", "blocked", "实际原因")), 3);
    var lease = fixture.lease.toBuilder().history(history).workingSet(facts).goal("精简刚才那篇").build();
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            mock(PersonalMemoryStore.class),
            fixture.knowledge,
            fixture.mcp,
            fixture.action,
            fixture.currentCandidateTools(),
            ArtifactFixtures.tools(),
            fixture.capture,
            fixture.tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            new InMemoryAgentStateStore(),
            fixture.tasks,
            Schedulers.immediate(),
            mock(AgentModelFactory.class),
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            CapabilityFixtures.missingSnapshot(),
            mock(com.donts.backend.agent.application.model.TaskModelSelections.class),
            new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
            null,
            null,
            null);
    var method =
        AgentScopeEngine.class.getDeclaredMethod(
            "initialInput",
            com.donts.backend.agent.application.task.dto.ExecutionLease.class,
            DemandSandbox.class,
            com.donts.backend.agent.application.task.dto.CapabilitySnapshot.class);
    method.setAccessible(true);
    @SuppressWarnings("unchecked")
    List<Msg> input = (List<Msg>) method.invoke(engine, lease, null, null);
    assertThat(input.getLast().getTextContent()).isEqualTo("精简刚才那篇");
    assertThat(input)
        .filteredOn(message -> message.getRole() == MsgRole.USER)
        .extracting(Msg::getTextContent)
        .anySatisfy(text -> assertThat(text).contains("真实文章", "doc", "7", "省略", "重读"));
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
    var facts =
        new ConversationContextSnapshot(
            List.of(
                WorkingSetEntry.builder()
                    .kind("document")
                    .objectId("doc")
                    .title("真实文章")
                    .revision(7L)
                    .taskId("old")
                    .goalRevision(1)
                    .build()),
            2,
            "数量上限");
    var history =
        new HistoryWindow(
            List.of(new ConversationExchange("old", "上次问题", "已停止解释", "blocked", "实际原因")), 3);
    var lease = fixture.lease.toBuilder().history(history).workingSet(facts).goal("精简刚才那篇").build();
    var checkpoint = mock(io.agentscope.core.state.AgentStateStore.class);
    when(checkpoint.exists(anyString(), anyString())).thenReturn(true);
    var engine =
        new AgentScopeEngine(
            new AgentModelProperties(),
            mock(PersonalMemoryStore.class),
            fixture.knowledge,
            fixture.mcp,
            fixture.action,
            fixture.currentCandidateTools(),
            ArtifactFixtures.tools(),
            fixture.capture,
            fixture.tavily,
            new ApprovalResumption(
                mock(com.donts.backend.agent.application.approval.port.ApprovalStore.class)),
            checkpoint,
            fixture.tasks,
            Schedulers.immediate(),
            mock(AgentModelFactory.class),
            mock(com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution.class),
            CapabilityFixtures.missingSnapshot(),
            mock(com.donts.backend.agent.application.model.TaskModelSelections.class),
            new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate(),
            null,
            null,
            null);
    var method =
        AgentScopeEngine.class.getDeclaredMethod(
            "initialInput",
            com.donts.backend.agent.application.task.dto.ExecutionLease.class,
            DemandSandbox.class,
            com.donts.backend.agent.application.task.dto.CapabilitySnapshot.class);
    method.setAccessible(true);
    @SuppressWarnings("unchecked")
    List<Msg> input = (List<Msg>) method.invoke(engine, lease, null, null);
    assertThat(input).extracting(Msg::getTextContent).containsExactly("精简刚才那篇");
  }
}
