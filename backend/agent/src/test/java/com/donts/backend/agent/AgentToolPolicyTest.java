package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.*;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentToolPolicyTest {
  /**
   * 单独列出核心常驻原语工具名称，用于检查模型目录。
   */
  static final Set<String> CORE =
      Set.of(
          "read_doc",
          "write_doc",
          "edit_doc",
          "search",
          "read_ref",
          "capture",
          "manage_doc",
          "manage_blog",
          "workspace",
          "ask_user",
          "delegate_tasks",
          "manage_schedule");

  /**
   * 可选联网原语工具名称，用于检查未启用时的权限。
   */
  static final Set<String> TAVILY = Set.of("web_search", "web_fetch");

  /**
   * 仅单轨个人助手保留的可信技能加载工具名。
   */
  static final Set<String> SKILL = Set.of("load_skill");

  @Test
  void enumCodesAreUniqueAndDescriptionsArePresentWithoutChangingWireNames() {
    Set<String> expected = new HashSet<>(CORE);
    expected.addAll(TAVILY);
    expected.addAll(SKILL);
    expected.add("render_diagram");
    expected.add("memory");
    expected.addAll(Set.of("mcp_discover", "mcp_call"));
    expected.addAll(List.of("read_file", "write_file", "edit_file", "execute", "publish_output"));
    expected.add("create_capture");
    assertThat(AgentTool.values())
        .extracting(AgentTool::getCode)
        .doesNotHaveDuplicates()
        .containsExactlyInAnyOrderElementsOf(expected);
    assertThat(AgentTool.values()).allSatisfy(tool -> assertThat(tool.getDesc()).isNotBlank());
    assertThat(AgentTool.find("unknown_tool")).isEmpty();
    assertThat(AgentTool.find(null)).isEmpty();
  }

  @Test
  void currentTaskAdmissionMetersTheOriginalToolCode() {
    Set<String> all = new HashSet<>(CORE);
    all.addAll(TAVILY);
    all.addAll(SKILL);
    all.addAll(
        List.of(
            "read_document_structure",
            "revise_document_candidate",
            "revise_document_artifact",
            "discard_document_candidate",
            "discard_document_artifact",
            "search_knowledge",
            "open_reference",
            "tavily_search",
            "unknown_tool",
            "shell",
            "plan_enter",
            "plan_write",
            "plan_exit"));
    Set<String> allowed = new HashSet<>(CORE);
    allowed.addAll(TAVILY);
    allowed.addAll(SKILL);
    allowed.addAll(AgentToolNames.SANDBOX_NAMES);
    Set<String> asks = new HashSet<>(allowed);
    asks.retainAll(AgentToolNames.WRITES);
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task")
            .admissionGoalRevision(1)
            .toolNames(allowed)
            .askToolNames(asks)
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(true)
            .executionInputs(
                com.donts.backend.agent.application.sandbox.dto.ExecutionInputs.empty())
            .build();
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("owner")
            .taskId("task")
            .budgetEpoch(1)
            .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
            .modelId("model")
            .modelVersion("v1")
            .initialOptions(
                com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .build();
    for (String code : all) {
      TaskBudgetStore store = mock(TaskBudgetStore.class);
      when(store.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
      RunLease lease =
          RunLease.builder()
              .runId("run")
              .taskId("task")
              .conversationId("conv")
              .ownerId("owner")
              .fencing(1)
              .goalRevision(1)
              .build();
      var middleware =
          new TaskExecutionMiddleware(
              store,
              mock(ExecutionHistoryStore.class),
              lease,
              policy,
              snapshot,
              () -> true,
              Schedulers.immediate(),
              mock(PersonalMemoryStore.class),
              Set.of(),
              null);
      ToolUseBlock call = ToolUseBlock.builder().id("call").name(code).input(Map.of()).build();
      var input = new ActingInput(List.of(call));
      AtomicInteger dispatches = new AtomicInteger();
      Runnable execute =
          () ->
              middleware
                  .onActing(
                      null,
                      io.agentscope.core.agent.RuntimeContext.empty(),
                      input,
                      next -> {
                        dispatches.incrementAndGet();
                        return Flux.empty();
                      })
                  .blockLast();
      if (allowed.contains(code)) {
        assertThatCode(execute::run).doesNotThrowAnyException();
        assertThat(dispatches).hasValue(1);
        verify(store)
            .reserveTool(eq(lease), eq(code), anyString(), anyString(), anyBoolean(), anyBoolean());
      } else {
        assertThatThrownBy(execute::run)
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Tool ACL denied");
        assertThat(dispatches).hasValue(0);
        verifyNoInteractions(store);
      }
    }
  }

  @Test
  void nativeApprovalAndOptionalCatalogHaveExactToolNames() {
    assertThat(AgentToolNames.CORE_NAMES).containsExactlyInAnyOrderElementsOf(CORE);
    Set<String> v3 = new HashSet<>(CORE);
    v3.addAll(TAVILY);
    v3.addAll(SKILL);
    v3.add("render_diagram");
    v3.add("memory");
    v3.addAll(Set.of("mcp_discover", "mcp_call"));
    assertThat(TaskToolCatalog.NON_SANDBOX_TOOLS).containsExactlyInAnyOrderElementsOf(v3);
    Set<String> implemented = new HashSet<>(v3);
    implemented.addAll(AgentToolNames.SANDBOX_NAMES);
    implemented.add("create_capture");
    assertThat(Arrays.stream(AgentTool.values()).map(AgentTool::getCode))
        .containsExactlyInAnyOrderElementsOf(implemented);
    assertThat(AgentToolNames.WRITES)
        .containsExactlyInAnyOrder(
            "write_doc",
            "edit_doc",
            "create_capture",
            "capture",
            "manage_doc",
            "manage_blog",
            "workspace",
            "mcp_call");
  }
}
