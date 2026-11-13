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
   * 独立列出的既有通用协议名，防止重构改变模型目录。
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
   * 可选Tavily协议名，不能因目录重构提前扩权。
   */
  static final Set<String> TAVILY =
      Set.of(
          "tavily_search",
          "tavily_extract",
          "tavily_crawl",
          "tavily_research",
          "tavily_research_result");

  /**
   * 各历史类型原有的共用允许范围，独立于新目录推导。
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
      switch (kind) {
        case EDIT -> allowed.addAll(List.of("read_document_structure", "prepare_document_edit"));
        case COLLECT -> allowed.addAll(List.of("read_capture", "create_capture_note"));
        case ACTION ->
            allowed.addAll(List.of("list_connection_actions", "prepare_connection_action"));
        default -> {}
      }
      for (String code : all) {
        TaskStore store = mock(TaskStore.class);
        ExecutionLease lease = ExecutionLease.builder().kind(kind.getCode()).build();
        var middleware =
            new TaskExecutionMiddleware(store, lease, () -> true, Schedulers.immediate());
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
