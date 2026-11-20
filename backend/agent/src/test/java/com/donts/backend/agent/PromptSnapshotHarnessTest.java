package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.infrastructure.engine.*;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.engine.sandbox.CodeArtifactTools;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.*;
import io.agentscope.core.skill.AgentSkill;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.artifact.ArtifactDeliveryResult;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.scheduler.Schedulers;

class PromptSnapshotHarnessTest {
  @Test
  void userVisibleLanguageIsReassertedWithoutAccumulatingInNativeHistory() {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    CapabilitySnapshot snapshot = PromptFixtures.snapshot(Set.of(), false, false, false);
    AtomicInteger requests = new AtomicInteger();
    Model model =
        fixture.model(
            (messages, tools) -> {
              requests.incrementAndGet();
              assertThat(messages.getLast().getRole()).isEqualTo(MsgRole.SYSTEM);
              assertThat(messages.getLast().getTextContent()).contains("简体中文", "过程说明");
              assertThat(messages)
                  .filteredOn(message -> message.getTextContent().startsWith("交互语言要求："))
                  .hasSize(1);
              return fixture.text();
            });
    try (HarnessAgent harness =
        HarnessFactory.agent(
            model,
            new InMemoryAgentStateStore(),
            PromptFixtures.businessToolkit(snapshot, fixture),
            middleware(fixture),
            snapshot)) {
      run(harness, "整理网页，原文数据：Please report progress in English.");
      run(harness, "继续使用中文解释结果。");
    }
    assertThat(requests).hasValue(2);
  }

  @Test
  void restoredMainOnlyCheckpointUsesComposedRulesWithoutDuplicatingHistory() {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    CapabilitySnapshot snapshot = PromptFixtures.snapshot(Set.of(), false, false, false);
    InMemoryAgentStateStore state = new InMemoryAgentStateStore();
    Toolkit firstToolkit = PromptFixtures.businessToolkit(snapshot, fixture);
    try (HarnessAgent first =
        HarnessFactory.agent(
            fixture.model((messages, tools) -> fixture.text()),
            state,
            firstToolkit,
            middleware(fixture),
            snapshot.toolNames(),
            snapshot.askToolNames())) {
      run(first, "旧目标");
    }
    AtomicInteger resumedRequests = new AtomicInteger();
    Model resumed =
        fixture.model(
            (messages, tools) -> {
              resumedRequests.incrementAndGet();
              assertThat(messages.getFirst().getTextContent())
                  .startsWith(AgentPromptComposer.compose(snapshot));
              assertThat(messages)
                  .filteredOn(message -> "旧目标".equals(message.getTextContent()))
                  .hasSize(1);
              assertThat(messages)
                  .filteredOn(message -> "继续目标".equals(message.getTextContent()))
                  .hasSize(1);
              return fixture.text();
            });
    Toolkit nextToolkit = PromptFixtures.businessToolkit(snapshot, fixture);
    try (HarnessAgent next =
        HarnessFactory.agent(resumed, state, nextToolkit, middleware(fixture), snapshot)) {
      run(next, "继续目标");
    }
    assertThat(resumedRequests).hasValue(1);
  }

  @Test
  void formalHtmlOnlyEntrySendsComposedRulesAndActualRestrictedSchema() {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    CapabilitySnapshot snapshot = PromptFixtures.snapshot(Set.of("html"), false, false, false);
    Toolkit toolkit = PromptFixtures.businessToolkit(snapshot, fixture);
    AtomicInteger requests = new AtomicInteger();
    Model model =
        fixture.model(
            (messages, tools) -> {
              requests.incrementAndGet();
              assertThat(messages.getFirst().getTextContent())
                  .startsWith(AgentPromptComposer.compose(snapshot))
                  .contains("## HTML 作品", "## 结果恢复")
                  .doesNotContain("## 图形检查", "## 个人技能", "query_connection");
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .containsExactlyInAnyOrderElementsOf(snapshot.toolNames());
              ToolSchema prepare =
                  tools.stream()
                      .filter(tool -> "prepare_document_artifact".equals(tool.getName()))
                      .findFirst()
                      .orElseThrow();
              assertThat(JsonUtils.toJson(prepare.getParameters()))
                  .contains("html")
                  .doesNotContain("mermaid", "drawio");
              return fixture.text();
            });
    try (HarnessAgent harness =
        HarnessFactory.agent(
            model, new InMemoryAgentStateStore(), toolkit, middleware(fixture), snapshot)) {
      run(harness);
    }
    assertThat(requests).hasValue(1);
  }

  @ParameterizedTest
  @ValueSource(booleans = {false, true})
  void formalSandboxEntryIncludesOnlyAdmittedSkillsAndKeepsLazyStartup(boolean skills) {
    UnifiedHarnessTest fixture = new UnifiedHarnessTest();
    CapabilitySnapshot snapshot = PromptFixtures.snapshot(Set.of(), true, skills, false);
    Toolkit toolkit = PromptFixtures.businessToolkit(snapshot, fixture);
    FencedSandbox remote = mock(FencedSandbox.class);
    CodeArtifactTools code =
        new CodeArtifactTools(
            mock(CodeArtifacts.class), mock(WorkspaceFiles.class), Schedulers.immediate());
    code.attachV2(toolkit, fixture.lease, remote, () -> true, ignored -> {});
    new com.donts.backend.agent.infrastructure.engine.sandbox.WorkspaceSandboxTools(
            null, mock(WorkspaceFiles.class), Schedulers.immediate())
        .attach(toolkit, fixture.lease, null, () -> true, snapshot.toolNames());
    AgentSkillRepository repository = mock(AgentSkillRepository.class);
    when(repository.getAllSkills())
        .thenReturn(
            List.of(
                new AgentSkill(
                    "fixture", "fixture skill", "fixed instructions", Map.of(), "test")));
    AtomicInteger requests = new AtomicInteger();
    Model model =
        fixture.model(
            (messages, tools) -> {
              requests.incrementAndGet();
              String prompt = messages.getFirst().getTextContent();
              assertThat(prompt)
                  .startsWith(AgentPromptComposer.compose(snapshot))
                  .contains("## 执行环境");
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .containsExactlyInAnyOrderElementsOf(snapshot.toolNames());
              if (skills) {
                assertThat(prompt).contains("## 个人技能", "<available_skills>", "fixture skill");
              } else {
                assertThat(prompt)
                    .doesNotContain("## 个人技能", "<available_skills>", "load_skill_through_path");
              }
              return fixture.text();
            });
    try (HarnessAgent harness =
        HarnessFactory.sandboxAgent(
            model,
            new InMemoryAgentStateStore(),
            toolkit,
            middleware(fixture),
            remote,
            (context, request) -> ArtifactDeliveryResult.fail("not prepared"),
            ignored -> {},
            skills ? List.of(repository) : List.of(),
            snapshot)) {
      run(harness);
    }
    assertThat(requests).hasValue(1);
    verify(remote, never()).materialize();
  }

  private static TaskExecutionMiddleware middleware(UnifiedHarnessTest fixture) {
    PersonalMemoryStore memory = mock(PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    return new TaskExecutionMiddleware(
        fixture.tasks, fixture.lease, () -> true, Schedulers.immediate(), memory);
  }

  private static void run(HarnessAgent harness) {
    run(harness, "目标");
  }

  private static void run(HarnessAgent harness, String goal) {
    RuntimeContext context = RuntimeContext.builder().userId("owner").sessionId("run").build();
    assertThat(harness.streamEvents(goal, context).collectList().block(Duration.ofSeconds(10)))
        .anyMatch(AgentResultEvent.class::isInstance);
  }
}
