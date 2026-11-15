package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

class ResultReadToolTest {
  @SuppressWarnings("unchecked")
  @Test
  void readerReturnsBoundedPageAndExplicitExpiryWithoutRereadingSource() throws Exception {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (ObjectProvider<com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(ObjectProvider.class);
    var instant = Instant.parse("2026-11-15T00:00:00Z");
    var results = new ExecutionResults(store, assets, Clock.fixed(instant, ZoneOffset.UTC));
    var lease = ExecutionLease.builder().ownerId("owner").taskId("task").goalRevision(1).build();
    String ref = results.store(lease, "call", "原始🙂内容");
    var type =
        Class.forName("com.donts.backend.agent.infrastructure.engine.context.ResultReadTool");
    var toolset =
        type.getConstructor(ExecutionResults.class, reactor.core.scheduler.Scheduler.class)
            .newInstance(results, Schedulers.immediate());
    var toolkit = (Toolkit) type.getMethod("toolkit", ExecutionLease.class).invoke(toolset, lease);
    var input = Map.<String, Object>of("resultRef", ref, "offset", 0, "limitBytes", 16384);
    var use =
        ToolUseBlock.builder().id("read-call").name("read_execution_result").input(input).build();
    var output =
        toolkit
            .getTool("read_execution_result")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    Map<?, ?> page =
        JsonUtils.fromJson(((TextBlock) output.getOutput().getFirst()).getText(), Map.class);
    assertThat(page.get("content")).isEqualTo("原始🙂内容");
    assertThat(page.get("complete")).isEqualTo(true);
    assertThat(output.getId()).isEqualTo("read-call");
    var expiredResults =
        new ExecutionResults(
            store, assets, Clock.fixed(instant.plus(Duration.ofDays(8)), ZoneOffset.UTC));
    var expiredSet =
        type.getConstructor(ExecutionResults.class, reactor.core.scheduler.Scheduler.class)
            .newInstance(expiredResults, Schedulers.immediate());
    var expiredToolkit =
        (Toolkit) type.getMethod("toolkit", ExecutionLease.class).invoke(expiredSet, lease);
    var expired =
        expiredToolkit
            .getTool("read_execution_result")
            .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
            .block();
    assertThat(((TextBlock) expired.getOutput().getFirst()).getText()).contains("expired");
  }
}
