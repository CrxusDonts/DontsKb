package com.donts.backend.agent.infrastructure.execution.task;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import io.agentscope.core.tool.ToolBase;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ReadToolConcurrencyTest {
  @Test
  void onlyVerifiedKnowledgeReadsExposeParallelSafety() {
    KnowledgeTools tools =
        new KnowledgeTools(
            mock(KnowledgeSearchApi.class), mock(KnowledgeMaterials.class), Schedulers.immediate());
    var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build());
    assertThat(((ToolBase) toolkit.getTool("search_knowledge")).isConcurrencySafe()).isTrue();
    assertThat(((ToolBase) toolkit.getTool("read_document")).isConcurrencySafe()).isFalse();
  }

  @Test
  void officialToolkitRunsIndependentSearchesTogether() throws Exception {
    KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
    java.util.concurrent.CountDownLatch entered = new java.util.concurrent.CountDownLatch(2);
    java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
    when(search.search(anyString(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              return java.util.List.of();
            });
    try (BoundedAgentIo taskIo = new BoundedAgentIo()) {
      var scheduler = Schedulers.fromExecutorService(taskIo);
      try {
        KnowledgeTools tools =
            new KnowledgeTools(search, mock(KnowledgeMaterials.class), scheduler);
        var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build());
        var first =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("one")
                .name("search_knowledge")
                .input(java.util.Map.of("q", "one"))
                .content("{\"q\":\"one\"}")
                .build();
        var second =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("two")
                .name("search_knowledge")
                .input(java.util.Map.of("q", "two"))
                .content("{\"q\":\"two\"}")
                .build();
        var result =
            toolkit
                .callTools(
                    java.util.List.of(first, second),
                    null,
                    mock(io.agentscope.core.agent.Agent.class),
                    io.agentscope.core.agent.RuntimeContext.builder()
                        .userId("owner")
                        .sessionId("run")
                        .build())
                .toFuture();
        boolean parallel = entered.await(2, java.util.concurrent.TimeUnit.SECONDS);
        release.countDown();
        var outputs = result.get(5, java.util.concurrent.TimeUnit.SECONDS);
        assertThat(parallel)
            .as(
                outputs.stream()
                    .map(item -> item.getState() + ":" + item.getOutput())
                    .toList()
                    .toString())
            .isTrue();
        assertThat(outputs).hasSize(2);
      } finally {
        scheduler.dispose();
      }
    }
  }

  @Test
  void onlyTavilySearchIsParallelSafe() {
    var gateway = mock(com.donts.backend.agent.application.tavily.port.TavilyGateway.class);
    when(gateway.available(any(), any())).thenReturn(true);
    var tools =
        new com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools(
            gateway,
            mock(com.donts.backend.agent.application.tavily.TavilyResearch.class),
            mock(KnowledgeMaterials.class),
            mock(TaskFence.class),
            mock(TaskMaterialStore.class),
            Schedulers.immediate());
    var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build(), () -> true);
    assertThat(((ToolBase) toolkit.getTool("tavily_search")).isConcurrencySafe()).isTrue();
    assertThat(((ToolBase) toolkit.getTool("tavily_extract")).isConcurrencySafe()).isFalse();
    assertThat(((ToolBase) toolkit.getTool("tavily_research")).isConcurrencySafe()).isFalse();
  }

  @Test
  void officialToolkitRunsIndependentTavilySearchesTogether() throws Exception {
    var gateway = mock(com.donts.backend.agent.application.tavily.port.TavilyGateway.class);
    when(gateway.available(any(), any())).thenReturn(true);
    var entered = new java.util.concurrent.CountDownLatch(2);
    var release = new java.util.concurrent.CountDownLatch(1);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              return new com.donts.backend.agent.application.tavily.dto.TavilyResponse(
                  null, "completed", "evidence");
            });
    var materials = mock(KnowledgeMaterials.class);
    when(materials.external(any(), anyString(), anyString(), anyString(), anyString(), any()))
        .thenAnswer(
            call -> {
              var view =
                  com.donts.backend.agent.application.material.dto.MaterialView.builder()
                      .id(call.getArgument(1))
                      .title("evidence")
                      .build();
              return new com.donts.backend.agent.application.material.dto.MaterialContent(
                  view, "evidence", null);
            });
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenReturn(true);
    try (BoundedAgentIo taskIo = new BoundedAgentIo()) {
      var scheduler = Schedulers.fromExecutorService(taskIo);
      try {
        var tools =
            new com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools(
                gateway,
                mock(com.donts.backend.agent.application.tavily.TavilyResearch.class),
                materials,
                fence,
                mock(TaskMaterialStore.class),
                scheduler);
        var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build(), () -> true);
        var first =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("one")
                .name("tavily_search")
                .input(java.util.Map.of("query", "one"))
                .content("{\"query\":\"one\"}")
                .build();
        var second =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("two")
                .name("tavily_search")
                .input(java.util.Map.of("query", "two"))
                .content("{\"query\":\"two\"}")
                .build();
        var result =
            toolkit
                .callTools(
                    java.util.List.of(first, second),
                    null,
                    mock(io.agentscope.core.agent.Agent.class),
                    io.agentscope.core.agent.RuntimeContext.builder()
                        .userId("owner")
                        .sessionId("run")
                        .build())
                .toFuture();
        boolean parallel = entered.await(2, java.util.concurrent.TimeUnit.SECONDS);
        release.countDown();
        var outputs = result.get(5, java.util.concurrent.TimeUnit.SECONDS);
        assertThat(parallel)
            .as(
                outputs.stream()
                    .map(item -> item.getState() + ":" + item.getOutput())
                    .toList()
                    .toString())
            .isTrue();
        assertThat(outputs).hasSize(2);
      } finally {
        scheduler.dispose();
      }
    }
  }

  @Test
  void officialToolkitSerializesDocumentReads() throws Exception {
    var materials = mock(KnowledgeMaterials.class);
    var entered = new java.util.concurrent.CountDownLatch(2);
    var release = new java.util.concurrent.CountDownLatch(1);
    when(materials.read(any(), anyString(), anyInt()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              var view =
                  com.donts.backend.agent.application.material.dto.MaterialView.builder()
                      .id("material")
                      .title("doc")
                      .build();
              return new com.donts.backend.agent.application.material.dto.MaterialPage(
                  view, 0, "body", null);
            });
    try (BoundedAgentIo taskIo = new BoundedAgentIo()) {
      var scheduler = Schedulers.fromExecutorService(taskIo);
      try {
        var toolkit =
            new KnowledgeTools(mock(KnowledgeSearchApi.class), materials, scheduler)
                .toolkit(RunLease.builder().ownerId("owner").build());
        var first =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("one")
                .name("read_document")
                .input(java.util.Map.of("documentId", "11111111-1111-4111-8111-111111111111"))
                .content("{\"documentId\":\"11111111-1111-4111-8111-111111111111\"}")
                .build();
        var second =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("two")
                .name("read_document")
                .input(java.util.Map.of("documentId", "22222222-2222-4222-8222-222222222222"))
                .content("{\"documentId\":\"22222222-2222-4222-8222-222222222222\"}")
                .build();
        var result =
            toolkit
                .callTools(
                    java.util.List.of(first, second),
                    null,
                    mock(io.agentscope.core.agent.Agent.class),
                    io.agentscope.core.agent.RuntimeContext.builder()
                        .userId("owner")
                        .sessionId("run")
                        .build())
                .toFuture();
        long deadline = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(2);
        while (entered.getCount() == 2 && System.nanoTime() < deadline) {
          Thread.sleep(10);
        }
        long stillWaiting = entered.getCount();
        release.countDown();
        var outputs = result.get(5, java.util.concurrent.TimeUnit.SECONDS);
        assertThat(stillWaiting).isEqualTo(1);
        assertThat(outputs).hasSize(2);
      } finally {
        scheduler.dispose();
      }
    }
  }

  @Test
  void officialToolkitDoesNotOverlapUnsafeWriteWithParallelReads() throws Exception {
    KnowledgeSearchApi search = mock(KnowledgeSearchApi.class);
    var entered = new java.util.concurrent.CountDownLatch(2);
    var release = new java.util.concurrent.CountDownLatch(1);
    var writeStarted = new java.util.concurrent.CountDownLatch(1);
    when(search.search(anyString(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              return java.util.List.of();
            });
    try (BoundedAgentIo taskIo = new BoundedAgentIo()) {
      var scheduler = Schedulers.fromExecutorService(taskIo);
      try {
        var toolkit =
            new KnowledgeTools(search, mock(KnowledgeMaterials.class), scheduler)
                .toolkit(RunLease.builder().ownerId("owner").build());
        var definition =
            ToolBase.builder()
                .name("unsafe_write")
                .description("test write")
                .concurrencySafe(false)
                .inputSchema(
                    com.donts.backend.agent.application.execution.tool.ToolSchemas.object(
                        java.util.Map.of(), java.util.List.of()));
        toolkit.registerTool(
            new ToolBase(definition) {
              @Override
              public reactor.core.publisher.Mono<io.agentscope.core.message.ToolResultBlock>
                  callAsync(io.agentscope.core.tool.ToolCallParam call) {
                return reactor.core.publisher.Mono.fromCallable(
                    () -> {
                      writeStarted.countDown();
                      return io.agentscope.core.message.ToolResultBlock.text("done");
                    });
              }
            });
        var first =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("one")
                .name("search_knowledge")
                .input(java.util.Map.of("q", "one"))
                .content("{\"q\":\"one\"}")
                .build();
        var second =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("two")
                .name("search_knowledge")
                .input(java.util.Map.of("q", "two"))
                .content("{\"q\":\"two\"}")
                .build();
        var write =
            io.agentscope.core.message.ToolUseBlock.builder()
                .id("three")
                .name("unsafe_write")
                .input(java.util.Map.of())
                .content("{}")
                .build();
        var result =
            toolkit
                .callTools(
                    java.util.List.of(first, second, write),
                    null,
                    mock(io.agentscope.core.agent.Agent.class),
                    io.agentscope.core.agent.RuntimeContext.builder()
                        .userId("owner")
                        .sessionId("run")
                        .build())
                .toFuture();
        try {
          assertThat(entered.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
          assertThat(writeStarted.await(100, java.util.concurrent.TimeUnit.MILLISECONDS)).isFalse();
        } finally {
          release.countDown();
        }
        assertThat(result.get(5, java.util.concurrent.TimeUnit.SECONDS)).hasSize(3);
        assertThat(writeStarted.getCount()).isZero();
      } finally {
        scheduler.dispose();
      }
    }
  }
}
