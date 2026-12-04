package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class ToolResultProjectionTest {
  @SuppressWarnings("unchecked")
  @Test
  void oldestLargeReadBecomesRecoverableReferenceWithSanitizedPreviewAndLatestFourStayWhole() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results =
        new ExecutionResults(
            store, assets, Clock.fixed(Instant.parse("2026-11-15T00:00:00Z"), ZoneOffset.UTC));
    var lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task")
            .conversationId("conversation")
            .runId("run")
            .goalRevision(2)
            .build();
    String original = "Bearer topsecret-token-value\n甲abc".repeat(400);
    List<Msg> messages = new ArrayList<>();
    for (int i = 0; i < 5; i++) {
      String id = "call-" + i;
      var call =
          ToolUseBlock.builder()
              .id(id)
              .name("search_knowledge")
              .input(Map.of("id", "doc-" + i))
              .build();
      var result =
          ToolResultBlock.builder()
              .id(id)
              .name("search_knowledge")
              .output(TextBlock.builder().text(original).build())
              .state(ToolResultState.SUCCESS)
              .build();
      messages.add(Msg.builder().role(MsgRole.ASSISTANT).content(call).build());
      messages.add(Msg.builder().role(MsgRole.TOOL).content(result).build());
    }
    var projection = new ToolResultProjection(results);
    List<Msg> projected = projection.project(lease, messages, true);
    assertThat(projected).hasSize(10);
    assertThat(projected.getFirst().getContentBlocks(ToolUseBlock.class).getFirst().getId())
        .isEqualTo("call-0");
    var first = projected.get(1).getContentBlocks(ToolResultBlock.class).getFirst();
    assertThat(first.getId()).isEqualTo("call-0");
    assertThat(projected.get(1).getRole()).isEqualTo(MsgRole.TOOL);
    String summary = ((TextBlock) first.getOutput().getFirst()).getText();
    assertThat(summary.getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(1024);
    Map<?, ?> parsed = JsonUtils.fromJson(summary, Map.class);
    assertThat(parsed.get("type")).isEqualTo("execution_result_ref");
    String preview = String.valueOf(parsed.get("preview"));
    assertThat(preview)
        .isNotBlank()
        .hasSizeLessThanOrEqualTo(160)
        .contains("[redacted]")
        .doesNotContain("topsecret-token-value");
    String ref = String.valueOf(parsed.get("resultRef"));
    assertThat(results.read(lease, ref, 0, 16384).content()).isEqualTo(original);
    for (int i = 1; i < 5; i++) {
      var full = projected.get(i * 2 + 1).getContentBlocks(ToolResultBlock.class).getFirst();
      assertThat(((TextBlock) full.getOutput().getFirst()).getText()).isEqualTo(original);
    }
    assertThat(projection.project(lease, messages, false)).isEqualTo(messages);
    // 已折叠存根不会在重复投影时被二次折叠。
    assertThat(projection.project(lease, projected, true)).isEqualTo(projected);
  }

  @SuppressWarnings("unchecked")
  @Test
  void resultWithoutAPrecedingMatchingCallIsNeverFolded() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results =
        new ExecutionResults(
            store, assets, Clock.fixed(Instant.parse("2026-11-15T00:00:00Z"), ZoneOffset.UTC));
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    String large = "x".repeat(9000);
    var output =
        ToolResultBlock.builder()
            .id("late")
            .name("search_knowledge")
            .state(ToolResultState.SUCCESS)
            .output(TextBlock.builder().text(large).build())
            .build();
    List<Msg> messages = new ArrayList<>();
    messages.add(Msg.builder().role(MsgRole.TOOL).content(output).build());
    for (int i = 0; i < 4; i++) {
      var recent =
          ToolResultBlock.builder()
              .id("r-" + i)
              .name("unknown")
              .output(TextBlock.builder().text("recent").build())
              .build();
      messages.add(Msg.builder().role(MsgRole.TOOL).content(recent).build());
    }
    var futureCall =
        ToolUseBlock.builder().id("late").name("search_knowledge").input(Map.of()).build();
    messages.add(Msg.builder().role(MsgRole.ASSISTANT).content(futureCall).build());
    var projection = new ToolResultProjection(results);
    assertThat(projection.project(lease, messages, true)).isEqualTo(messages);
  }

  @SuppressWarnings("unchecked")
  @Test
  void olderSmallReadsAreFoldedWhenNinetySixKibInlineTargetIsExceeded() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results = new ExecutionResults(store, assets, Clock.systemUTC());
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    // 15 * 7000 = 105,000 bytes > 96 KiB (98,304) 且 < 128 KiB (131,072)，验证阈值已降至 96 KiB。
    List<Msg> messages = new ArrayList<>();
    for (int i = 0; i < 15; i++) {
      String id = "small-" + i;
      messages.add(
          Msg.builder()
              .role(MsgRole.ASSISTANT)
              .content(
                  ToolUseBlock.builder().id(id).name("search_knowledge").input(Map.of()).build())
              .build());
      messages.add(
          Msg.builder()
              .role(MsgRole.TOOL)
              .content(
                  ToolResultBlock.builder()
                      .id(id)
                      .name("search_knowledge")
                      .state(ToolResultState.SUCCESS)
                      .output(TextBlock.builder().text("x".repeat(7000)).build())
                      .build())
              .build());
    }
    var projected = new ToolResultProjection(results).project(lease, messages, true);
    var first = projected.get(1).getContentBlocks(ToolResultBlock.class).getFirst();
    assertThat(((TextBlock) first.getOutput().getFirst()).getText())
        .contains("execution_result_ref");
    assertThat(projected.subList(22, 30)).isEqualTo(messages.subList(22, 30));
  }

  @SuppressWarnings("unchecked")
  @Test
  void expandedParentFoldableToolsAreFoldedWhileEditBaselinesApprovalsFailuresAndImagesStayWhole() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results = new ExecutionResults(store, assets, Clock.systemUTC());
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();

    List<String> foldableTools =
        List.of(
            "read_document",
            "open_reference",
            "execute",
            "read_file",
            "list_files",
            "glob_files",
            "grep_files",
            "tavily_search",
            "tavily_extract",
            "tavily_crawl",
            "tavily_research_result",
            "delegate_tasks",
            "list_connection_tools",
            "list_connection_actions");
    List<String> protectedTools =
        List.of(
            "read_document_blocks",
            "read_block_source",
            "prepare_document_edit",
            "prepare_document_create",
            "revise_document_candidate",
            "inspect_document_candidate",
            "apply_document_candidate",
            "create_capture_note",
            "ask_user",
            "request_mcp_access");

    List<Msg> messages = new ArrayList<>();
    for (String tool : foldableTools) {
      appendPair(messages, "fold-" + tool, tool, ToolResultState.SUCCESS, "正文".repeat(3500));
    }
    for (String tool : protectedTools) {
      appendPair(messages, "keep-" + tool, tool, ToolResultState.SUCCESS, "基准".repeat(3500));
    }
    // 失败工具结果与图片结果同样严格保护，永不折叠。
    appendPair(messages, "failed-read", "read_file", ToolResultState.ERROR, "错误".repeat(3500));
    messages.add(
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(
                ToolUseBlock.builder().id("img-read").name("read_file").input(Map.of()).build())
            .build());
    messages.add(
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(
                ToolResultBlock.builder()
                    .id("img-read")
                    .name("read_file")
                    .state(ToolResultState.SUCCESS)
                    .output(
                        List.of(
                            TextBlock.builder().text("说明".repeat(3500)).build(),
                            new ImageBlock(new URLSource("https://example.test/chart.png"))))
                    .build())
            .build());
    for (int i = 0; i < 4; i++) {
      appendPair(messages, "recent-" + i, "search_knowledge", ToolResultState.SUCCESS, "recent");
    }

    var projection = new ToolResultProjection(results);
    List<Msg> projected = projection.project(lease, messages, true);

    Map<String, ToolResultBlock> byId = new LinkedHashMap<>();
    for (Msg message : projected) {
      for (ToolResultBlock block : message.getContentBlocks(ToolResultBlock.class)) {
        byId.put(block.getId(), block);
      }
    }
    for (String tool : foldableTools) {
      String text = ((TextBlock) byId.get("fold-" + tool).getOutput().getFirst()).getText();
      assertThat(text).as("parent tool %s should fold", tool).contains("execution_result_ref");
    }
    for (String tool : protectedTools) {
      String text = ((TextBlock) byId.get("keep-" + tool).getOutput().getFirst()).getText();
      assertThat(text)
          .as("protected tool %s must remain whole", tool)
          .doesNotContain("execution_result_ref");
    }
    assertThat(((TextBlock) byId.get("failed-read").getOutput().getFirst()).getText())
        .doesNotContain("execution_result_ref");
    assertThat(byId.get("img-read").getOutput()).hasSize(2);
  }

  private static void appendPair(
      List<Msg> messages, String id, String name, ToolResultState state, String text) {
    messages.add(
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(ToolUseBlock.builder().id(id).name(name).input(Map.of()).build())
            .build());
    messages.add(
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(
                ToolResultBlock.builder()
                    .id(id)
                    .name(name)
                    .state(state)
                    .output(TextBlock.builder().text(text).build())
                    .build())
            .build());
  }
}
