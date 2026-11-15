package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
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
   * 各历史任务类型共用的允许范围，用于独立核对工具目录。
   */
  static final Set<String> LEGACY =
      Set.of(
          "plan_enter",
          "plan_write",
          "load_skill_through_path",
          "search_knowledge",
          "read_document",
          "list_connection_tools",
          "query_connection");

  @Test
  void enumCodesAreUniqueAndDescriptionsArePresentWithoutChangingWireNames() {
    Set<String> expected = new HashSet<>(CORE);
    expected.addAll(TAVILY);
    expected.addAll(LEGACY);
    expected.add("read_execution_result");
    expected.add("read_document_structure");
    expected.add("revise_document_candidate");
    expected.add("revise_document_artifact");
    expected.add("discard_document_candidate");
    expected.add("discard_document_artifact");
    expected.addAll(
        List.of(
            "read_file",
            "write_file",
            "edit_file",
            "grep_files",
            "glob_files",
            "list_files",
            "execute",
            "deliver_artifact",
            "prepare_code_artifact",
            "commit_code_artifact",
            "find_code_artifacts",
            "load_code_artifact"));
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
    all.addAll(LEGACY);
    all.addAll(
        List.of(
            "read_document_structure",
            "revise_document_candidate",
            "revise_document_artifact",
            "discard_document_candidate",
            "discard_document_artifact",
            "read_execution_result",
            "unknown_tool",
            "shell",
            "plan_exit"));
    for (TaskKind kind : List.of(TaskKind.AGENT)) {
      Set<String> allowed = new HashSet<>(kind == TaskKind.AGENT ? CORE : LEGACY);
      allowed.addAll(TAVILY);
      if (kind == TaskKind.AGENT) {
        allowed.addAll(
            com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.SANDBOX_NAMES);
        allowed.addAll(
            List.of(
                "revise_document_candidate",
                "revise_document_artifact",
                "discard_document_candidate",
                "discard_document_artifact"));
      }
      switch (kind) {
        case EDIT -> allowed.addAll(List.of("read_document_structure", "prepare_document_edit"));
        case COLLECT -> allowed.addAll(List.of("read_capture", "create_capture_note"));
        case ACTION ->
            allowed.addAll(List.of("list_connection_actions", "prepare_connection_action"));
        default -> {}
      }
      for (String code : all) {
        TaskStore store = mock(TaskStore.class);
        when(store.remaining(any()))
            .thenReturn(
                new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                    600_000, 128));
        ExecutionLease lease =
            ExecutionLease.builder()
                .kind(kind)
                .policy(
                    com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                        .ownerId("owner")
                        .taskId("task")
                        .budgetEpoch(1)
                        .limits(
                            com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                        .modelId("model")
                        .modelVersion("v1")
                        .initialOptions(
                            com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                                .defaults())
                        .build())
                .build();
        var middleware =
            new TaskExecutionMiddleware(
                store,
                lease,
                () -> true,
                Schedulers.immediate(),
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
              .reserveTool(
                  eq(lease), eq(code), anyString(), anyString(), anyBoolean(), anyBoolean());
        } else {
          assertThatThrownBy(execute::run)
              .isInstanceOf(IllegalStateException.class)
              .hasMessage("Tool ACL denied");
          assertThat(dispatches).hasValue(0);
          verifyNoInteractions(store);
        }
      }
    }
  }

  @Test
  void nativeApprovalAndOptionalCatalogRemainUnchanged() {
    assertThat(AgentToolCatalog.CORE_NAMES).containsExactlyInAnyOrderElementsOf(CORE);
    Set<String> all = new HashSet<>(CORE);
    all.addAll(TAVILY);
    assertThat(AgentToolCatalog.NAMES).containsExactlyInAnyOrderElementsOf(all);
    Set<String> v2 = new HashSet<>(all);
    v2.add("read_execution_result");
    v2.add("revise_document_candidate");
    v2.add("revise_document_artifact");
    v2.add("discard_document_candidate");
    v2.add("discard_document_artifact");
    assertThat(AgentToolCatalog.ALL_NAMES).containsExactlyInAnyOrderElementsOf(v2);
    assertThat(AgentToolCatalog.WRITES)
        .containsExactlyInAnyOrder(
            "apply_document_candidate", "create_capture_note", "prepare_connection_action");
  }
}
