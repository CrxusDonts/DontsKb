package com.donts.backend.agent.infrastructure.execution.task;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.tavily.dto.TavilyResponse;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ReadToolConcurrencyTest {
  @Test
  void unifiedReadToolsDeclareParallelSafetyAndWriteToolsStaySerial() {
    UnifiedSearchTool search =
        new UnifiedSearchTool(
            mock(KnowledgeSearchApi.class),
            null,
            mock(OpenReference.class),
            mock(SearchHandleIndex.class));
    UnifiedReadRefTool readRef =
        new UnifiedReadRefTool(
            mock(OpenReference.class),
            mock(KnowledgeMaterials.class),
            mock(TaskMaterialStore.class),
            mock(ConversationStore.class));
    assertThat(search.concurrencySafe()).isTrue();
    assertThat(readRef.concurrencySafe()).isTrue();

    DocumentAuthoringTools authoring =
        new DocumentAuthoringTools(
            mock(), mock(KnowledgeApi.class), mock(TaskFence.class), null, Schedulers.immediate());
    Toolkit docToolkit =
        authoring.toolkit(
            RunLease.builder().ownerId("owner").build(),
            () -> true,
            com.donts.backend.agent.domain.task.model.ApprovalMode.DEFAULT,
            null,
            null);
    assertThat(((ToolBase) docToolkit.getTool("read_doc")).isConcurrencySafe()).isTrue();
    assertThat(((ToolBase) docToolkit.getTool("write_doc")).isConcurrencySafe()).isFalse();
    assertThat(((ToolBase) docToolkit.getTool("edit_doc")).isConcurrencySafe()).isFalse();
  }

  @Test
  void tavilyWebSearchAndWebFetchAreBothParallelSafe() {
    var gateway = mock(TavilyGateway.class);
    when(gateway.available(any(), any())).thenReturn(true);
    var tools =
        new TavilyTools(
            gateway,
            mock(KnowledgeMaterials.class),
            mock(TaskFence.class),
            mock(TaskMaterialStore.class),
            Schedulers.immediate());
    var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build(), () -> true);
    assertThat(((ToolBase) toolkit.getTool("web_search")).isConcurrencySafe()).isTrue();
    assertThat(((ToolBase) toolkit.getTool("web_fetch")).isConcurrencySafe()).isTrue();
    assertThat(toolkit.getToolNames()).containsExactlyInAnyOrder("web_search", "web_fetch");
  }

  @Test
  void officialToolkitRunsIndependentWebSearchesTogetherAndSerializesUnsafeWrite()
      throws Exception {
    var gateway = mock(TavilyGateway.class);
    when(gateway.available(any(), any())).thenReturn(true);
    var entered = new CountDownLatch(2);
    var release = new CountDownLatch(1);
    var writeStarted = new CountDownLatch(1);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenAnswer(
            call -> {
              entered.countDown();
              release.await();
              return new TavilyResponse(null, "completed", "evidence");
            });
    var materials = mock(KnowledgeMaterials.class);
    when(materials.external(any(), anyString(), anyString(), anyString(), anyString(), any()))
        .thenAnswer(
            call -> {
              var view = MaterialView.builder().id(call.getArgument(1)).title("evidence").build();
              return new MaterialContent(view, "evidence", null);
            });
    var fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenReturn(true);
    try (BoundedAgentIo taskIo = new BoundedAgentIo()) {
      var scheduler = Schedulers.fromExecutorService(taskIo);
      try {
        var tools =
            new TavilyTools(gateway, materials, fence, mock(TaskMaterialStore.class), scheduler);
        var toolkit = tools.toolkit(RunLease.builder().ownerId("owner").build(), () -> true);
        var definition =
            ToolBase.builder()
                .name("unsafe_write")
                .description("test write")
                .concurrencySafe(false)
                .inputSchema(
                    com.donts.backend.agent.application.execution.tool.ToolSchemas.object(
                        Map.of(), List.of()));
        toolkit.registerTool(
            new ToolBase(definition) {
              @Override
              public reactor.core.publisher.Mono<ToolResultBlock> callAsync(
                  io.agentscope.core.tool.ToolCallParam call) {
                return reactor.core.publisher.Mono.fromCallable(
                    () -> {
                      writeStarted.countDown();
                      return ToolResultBlock.text("done");
                    });
              }
            });
        var first =
            ToolUseBlock.builder()
                .id("one")
                .name("web_search")
                .input(Map.of("query", "one"))
                .content("{\"query\":\"one\"}")
                .build();
        var second =
            ToolUseBlock.builder()
                .id("two")
                .name("web_search")
                .input(Map.of("query", "two"))
                .content("{\"query\":\"two\"}")
                .build();
        var write =
            ToolUseBlock.builder()
                .id("three")
                .name("unsafe_write")
                .input(Map.of())
                .content("{}")
                .build();
        var result =
            toolkit
                .callTools(
                    List.of(first, second, write),
                    null,
                    mock(io.agentscope.core.agent.Agent.class),
                    io.agentscope.core.agent.RuntimeContext.builder()
                        .userId("owner")
                        .sessionId("run")
                        .build())
                .toFuture();
        try {
          assertThat(entered.await(2, TimeUnit.SECONDS)).isTrue();
          assertThat(writeStarted.await(100, TimeUnit.MILLISECONDS)).isFalse();
        } finally {
          release.countDown();
        }
        assertThat(result.get(5, TimeUnit.SECONDS)).hasSize(3);
        assertThat(writeStarted.getCount()).isZero();
      } finally {
        scheduler.dispose();
      }
    }
  }
}
