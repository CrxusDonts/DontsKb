package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.RunLease;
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
  void oldestLargeReadBecomesRecoverableReferenceAndLatestFourStayWhole() throws Exception {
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
    String original = "甲abc".repeat(2000);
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
    var type =
        Class.forName("com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection");
    var projection = type.getConstructor(ExecutionResults.class).newInstance(results);
    var method = type.getMethod("project", RunLease.class, List.class, boolean.class);
    List<Msg> projected = (List<Msg>) method.invoke(projection, lease, messages, true);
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
    String ref = String.valueOf(parsed.get("resultRef"));
    assertThat(results.read(lease, ref, 0, 16384).content()).isEqualTo(original);
    for (int i = 1; i < 5; i++) {
      var full = projected.get(i * 2 + 1).getContentBlocks(ToolResultBlock.class).getFirst();
      assertThat(((TextBlock) full.getOutput().getFirst()).getText()).isEqualTo(original);
    }
    assertThat((List<Msg>) method.invoke(projection, lease, messages, false)).isEqualTo(messages);
  }

  @SuppressWarnings("unchecked")
  @Test
  void resultWithoutAPrecedingMatchingCallIsNeverFolded() throws Exception {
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
    var type =
        Class.forName("com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection");
    var instance = type.getConstructor(ExecutionResults.class).newInstance(results);
    var method = type.getMethod("project", RunLease.class, List.class, boolean.class);
    assertThat((List<Msg>) method.invoke(instance, lease, messages, true)).isEqualTo(messages);
  }

  @SuppressWarnings("unchecked")
  @Test
  void olderSmallReadsAreFoldedWhenInlineTargetIsExceeded() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results = new ExecutionResults(store, assets, Clock.systemUTC());
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    List<Msg> messages = new ArrayList<>();
    for (int i = 0; i < 20; i++) {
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
    var projected =
        new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results)
            .project(lease, messages, true);
    var first = projected.get(1).getContentBlocks(ToolResultBlock.class).getFirst();
    assertThat(((TextBlock) first.getOutput().getFirst()).getText())
        .contains("execution_result_ref");
    assertThat(projected.subList(32, 40)).isEqualTo(messages.subList(32, 40));
  }

  @SuppressWarnings("unchecked")
  @Test
  void potentiallyCurrentDocumentBaselineRemainsWhole() {
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results =
        new ExecutionResults(
            new ExecutionResultReadTest.MemoryResultStore(), assets, Clock.systemUTC());
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    List<Msg> messages = new ArrayList<>();
    var call =
        ToolUseBlock.builder()
            .id("baseline")
            .name("read_document")
            .input(Map.of("documentId", "target"))
            .build();
    var output =
        ToolResultBlock.builder()
            .id("baseline")
            .name("read_document")
            .state(ToolResultState.SUCCESS)
            .output(TextBlock.builder().text("baseline".repeat(1500)).build())
            .build();
    messages.add(Msg.builder().role(MsgRole.ASSISTANT).content(call).build());
    messages.add(Msg.builder().role(MsgRole.TOOL).content(output).build());
    for (int i = 0; i < 4; i++)
      messages.add(
          Msg.builder()
              .role(MsgRole.TOOL)
              .content(
                  ToolResultBlock.builder()
                      .id("recent-" + i)
                      .name("unknown")
                      .output(TextBlock.builder().text("recent").build())
                      .build())
              .build());
    var projection =
        new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results);
    assertThat(projection.project(lease, messages, true)).isEqualTo(messages);
  }

  @SuppressWarnings("unchecked")
  @Test
  void delegatedReadOnlyProjectionFoldsOldDocumentAndReferenceReads() {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var results =
        new ExecutionResults(
            store, assets, Clock.fixed(Instant.parse("2026-12-04T00:00:00Z"), ZoneOffset.UTC));
    var lease = RunLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    List<Msg> messages = new ArrayList<>();
    for (String tool : List.of("read_document", "open_reference")) {
      String id = "call-" + tool;
      messages.add(
          Msg.builder()
              .role(MsgRole.ASSISTANT)
              .content(ToolUseBlock.builder().id(id).name(tool).input(Map.of()).build())
              .build());
      messages.add(
          Msg.builder()
              .role(MsgRole.TOOL)
              .content(
                  ToolResultBlock.builder()
                      .id(id)
                      .name(tool)
                      .state(ToolResultState.SUCCESS)
                      .output(TextBlock.builder().text("长正文".repeat(3500)).build())
                      .build())
              .build());
    }
    for (int i = 0; i < 4; i++) {
      messages.add(
          Msg.builder()
              .role(MsgRole.TOOL)
              .content(
                  ToolResultBlock.builder()
                      .id("recent-" + i)
                      .name("search_knowledge")
                      .output(TextBlock.builder().text("recent").build())
                      .build())
              .build());
    }
    var projection =
        new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results);
    List<Msg> projected = projection.project(lease, messages, true, true);
    String foldedDoc =
        ((TextBlock)
                projected
                    .get(1)
                    .getContentBlocks(ToolResultBlock.class)
                    .getFirst()
                    .getOutput()
                    .getFirst())
            .getText();
    String foldedRef =
        ((TextBlock)
                projected
                    .get(3)
                    .getContentBlocks(ToolResultBlock.class)
                    .getFirst()
                    .getOutput()
                    .getFirst())
            .getText();
    assertThat(foldedDoc).contains("execution_result_ref");
    assertThat(foldedRef).contains("execution_result_ref");
  }
}
