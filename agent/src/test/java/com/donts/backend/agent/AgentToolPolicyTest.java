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
          "request_document_approval");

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
    expected.add("read_document_structure");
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
  void everyTaskKindKeepsItsExistingAdmissionAndMetersTheOriginalToolCode() {
    Set<String> all = new HashSet<>(CORE);
    all.addAll(TAVILY);
    all.addAll(LEGACY);
    all.addAll(List.of("read_document_structure", "unknown_tool", "shell", "plan_exit"));
    for (TaskKind kind : TaskKind.values()) {
      Set<String> allowed = new HashSet<>(kind == TaskKind.AGENT ? CORE : LEGACY);
      allowed.addAll(TAVILY);
      if (kind == TaskKind.AGENT) {
        allowed.addAll(
            com.donts.backend.agent.infrastructure.engine.AgentToolCatalog.SANDBOX_NAMES);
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
        ExecutionLease lease = ExecutionLease.builder().kind(kind).build();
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
                        null,
                        input,
                        next -> {
                          dispatches.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast();
        if (allowed.contains(code)) {
          assertThatCode(execute::run).doesNotThrowAnyException();
          assertThat(dispatches).hasValue(1);
          verify(store).reserveTool(lease, code);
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
    assertThat(AgentToolCatalog.WRITES)
        .containsExactlyInAnyOrder(
            "request_document_approval", "create_capture_note", "prepare_connection_action");
  }
}
