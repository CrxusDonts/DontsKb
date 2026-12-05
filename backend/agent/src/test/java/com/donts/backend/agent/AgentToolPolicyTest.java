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
   * 单独列出通用工具名称，用于检查模型目录。
   */
  static final Set<String> CORE =
      Set.of(
          "open_reference",
          "search_knowledge",
          "read_document",
          "read_capture",
          "create_capture_note",
          "list_connection_tools",
          "query_connection",
          "list_connection_actions",
          "prepare_connection_action",
          "get_document_capabilities",
          "read_block_source",
          "prepare_document_artifact",
          "inspect_document_artifact",
          "read_document_blocks",
          "prepare_document_create",
          "prepare_document_edit",
          "inspect_document_candidate",
          "apply_document_candidate");

  /**
   * 可选的 Tavily 工具名称，用于检查未启用时的权限。
   */
  static final Set<String> TAVILY =
      Set.of(
          "tavily_search",
          "tavily_extract",
          "tavily_crawl",
          "tavily_research",
          "tavily_research_result");

  /**
   * 仅单轨个人助手保留的可信技能加载工具名。
   */
  static final Set<String> SKILL = Set.of("load_skill_through_path");

  @Test
  void enumCodesAreUniqueAndDescriptionsArePresentWithoutChangingWireNames() {
    Set<String> expected = new HashSet<>(CORE);
    expected.addAll(TAVILY);
    expected.addAll(SKILL);
    expected.add("read_execution_result");
    expected.add("revise_document_candidate");
    expected.add("revise_document_artifact");
    expected.add("discard_document_candidate");
    expected.add("discard_document_artifact");
    expected.add("ask_user");
    expected.add("request_mcp_access");
    expected.add("delegate_tasks");
    expected.add("search_references");
    expected.add("manage_schedule");
    expected.addAll(Set.of("memory_save", "memory_correct", "memory_forget", "recall_episodes"));
    expected.addAll(
        List.of(
            "read_file",
            "write_file",
            "edit_file",
            "grep_files",
            "glob_files",
            "list_files",
            "execute",
            "publish_workspace_output",
            "sync_materials_to_sandbox",
            "inspect_sandbox_image"));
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
            "read_execution_result",
            "ask_user",
            "unknown_tool",
            "shell",
            "plan_enter",
            "plan_write",
            "plan_exit"));
    Set<String> allowed = new HashSet<>(CORE);
    allowed.addAll(TAVILY);
    allowed.addAll(SKILL);
    allowed.addAll(AgentToolNames.SANDBOX_NAMES);
    allowed.addAll(
        List.of(
            "revise_document_candidate",
            "revise_document_artifact",
            "discard_document_candidate",
            "discard_document_artifact",
            "ask_user"));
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
    Set<String> v2 = new HashSet<>(CORE);
    v2.addAll(TAVILY);
    v2.addAll(SKILL);
    v2.add("read_execution_result");
    v2.add("revise_document_candidate");
    v2.add("revise_document_artifact");
    v2.add("discard_document_candidate");
    v2.add("discard_document_artifact");
    v2.add("ask_user");
    v2.add("request_mcp_access");
    v2.add("delegate_tasks");
    v2.add("search_references");
    v2.add("manage_schedule");
    v2.addAll(Set.of("memory_save", "memory_correct", "memory_forget", "recall_episodes"));
    assertThat(TaskToolCatalog.NON_SANDBOX_TOOLS).containsExactlyInAnyOrderElementsOf(v2);
    Set<String> implemented = new HashSet<>(v2);
    implemented.addAll(AgentToolNames.SANDBOX_NAMES);
    assertThat(Arrays.stream(AgentTool.values()).map(AgentTool::getCode))
        .containsExactlyInAnyOrderElementsOf(implemented);
    assertThat(AgentToolNames.WRITES)
        .containsExactlyInAnyOrder(
            "apply_document_candidate",
            "create_capture_note",
            "prepare_connection_action",
            "request_mcp_access");
  }
}
