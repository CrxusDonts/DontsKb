package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.dto.SearchCandidate;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.mcp.McpAccessRequests;
import com.donts.backend.agent.application.mcp.McpBusinessAccess;
import com.donts.backend.agent.application.mcp.dto.McpToolCatalog;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.google.common.base.Utf8;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

/** Task 7 统一高组合原语工具（search / read_ref / tool_search / mcp_call）核心契约单测。 */
class UnifiedToolsV3Test {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .goalRevision(1)
          .fencing(1)
          .build();

  @Test
  @SuppressWarnings("unchecked")
  void unifiedSearchMergesKnowledgeCapturesAndReferencesWithSourceUrl() {
    KnowledgeSearchApi knowledgeSearch = mock(KnowledgeSearchApi.class);
    when(knowledgeSearch.search(eq("owner-1"), any()))
        .thenReturn(
            List.of(
                KnowledgeSearchApi.SearchHit.builder()
                    .documentId("doc-1")
                    .title("架构手册")
                    .snippet("核心设计原则")
                    .sourceBlockId("b1")
                    .matchedBy("title")
                    .score(3)
                    .updatedAt(Instant.EPOCH)
                    .build()));
    CaptureSearchApi captureSearch = mock(CaptureSearchApi.class);
    when(captureSearch.search(eq("owner-1"), eq("架构"), any(), any(), anyInt()))
        .thenReturn(
            List.of(
                CaptureSearchApi.SearchHit.builder()
                    .captureId("cap-1")
                    .kind("link")
                    .title("Web 摘录")
                    .snippet("来自外部页面的摘要")
                    .sourceUrl("https://example.org/arch")
                    .matchedBy("title")
                    .score(3)
                    .updatedAt(Instant.EPOCH)
                    .build()));
    ObjectProvider<CaptureSearchApi> captureProvider = mock(ObjectProvider.class);
    when(captureProvider.getIfAvailable()).thenReturn(captureSearch);
    OpenReference openReference = mock(OpenReference.class);
    when(openReference.search(LEASE, "架构", null, 10))
        .thenReturn(
            List.of(
                VisibleWorkRef.builder()
                    .handle("m1")
                    .ref(new MaterialRef("task-0", "mat-1", "a".repeat(64)))
                    .title("历史调研")
                    .versionLabel("r1")
                    .sourceUrl("https://example.org/research")
                    .sourceTaskId("task-0")
                    .goalRevision(1)
                    .touchedAt(Instant.EPOCH)
                    .build()));

    SearchHandleIndex handles = mock(SearchHandleIndex.class);
    when(handles.register(eq(LEASE), any()))
        .thenAnswer(
            invocation -> {
              Map<com.donts.backend.agent.domain.task.model.WorkRef, String> titles =
                  invocation.getArgument(1);
              return titles.keySet().stream()
                  .collect(
                      java.util.stream.Collectors.toMap(
                          ref -> ref, ref -> ref.type().getHandlePrefix() + "1"));
            });
    UnifiedSearchTool tool =
        new UnifiedSearchTool(knowledgeSearch, captureProvider, openReference, handles);
    UnifiedSearchTool.Input input = tool.inputSchema(false).decode(Map.of("query", "架构"));
    ToolCall call =
        ToolCall.builder()
            .lease(LEASE)
            .callId("c1")
            .toolName(AgentToolNames.SEARCH)
            .inputHash("h1")
            .active(() -> true)
            .build();
    ToolOutcome<List<SearchCandidate>> outcome = tool.invoke(input, call);

    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    List<SearchCandidate> hits = ((ToolOutcome.Succeeded<List<SearchCandidate>>) outcome).value();
    assertThat(hits).hasSize(3);
    assertThat(hits.getFirst().handle()).isEqualTo("d1");
    assertThat(hits.get(1).handle()).isEqualTo("c1");
    assertThat(JsonUtils.toJson(hits)).doesNotContain("doc-1", "cap-1");
    assertThat(hits)
        .extracting(SearchCandidate::kind)
        .containsExactly("document", "capture", "reference:material");
    assertThat(hits.get(1).sourceUrl()).isEqualTo("https://example.org/arch");
    assertThat(hits.get(2).sourceUrl()).isEqualTo("https://example.org/research");
  }

  @Test
  void unifiedReadRefBoundsUtf8To16KiBAndPreservesSourceUrl() {
    OpenReference openReference = mock(OpenReference.class);
    KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);

    String hugeChinese = "架构设计说明😀".repeat(2500);
    String captureId = UUID.randomUUID().toString();
    String materialId = UUID.randomUUID().toString();
    MaterialCard card =
        new MaterialCard(
            MaterialCardKind.WEB_PAGE,
            "example.org",
            "摘要",
            "https://example.org/long-article",
            List.of());
    MaterialView meta =
        MaterialView.builder().id(materialId).title("长文摘录").revision(2L).card(card).build();
    MaterialContent frozen = new MaterialContent(meta, hugeChinese, null);
    when(materials.freeze(LEASE, MaterialView.CAPTURE_PREFIX + captureId)).thenReturn(frozen);
    when(materials.content("owner-1", frozen)).thenReturn(hugeChinese);

    UnifiedReadRefTool tool =
        new UnifiedReadRefTool(
            openReference, materials, materialStore, mock(ConversationStore.class));
    UnifiedReadRefTool.Input input = tool.inputSchema(false).decode(Map.of("captureId", captureId));
    ToolCall call =
        ToolCall.builder()
            .lease(LEASE)
            .callId("c2")
            .toolName(AgentToolNames.READ_REF)
            .inputHash("h2")
            .active(() -> true)
            .build();
    ToolOutcome<OpenReferenceResult> outcome = tool.invoke(input, call);

    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    OpenReferenceResult data = ((ToolOutcome.Succeeded<OpenReferenceResult>) outcome).value();
    assertThat(Utf8.encodedLength(data.content()))
        .isLessThanOrEqualTo(BoundedToolOutput.MAX_MATERIAL_READ_BYTES);
    assertThat(data.hasMore()).isTrue();
    assertThat(data.nextOffset()).isPositive();
    assertThat(data.sourceUrl()).isEqualTo("https://example.org/long-article");
    verify(materialStore).recordRead(eq(LEASE), eq(materialId), eq(0), anyInt());
  }

  @Test
  void toolSearchHintsRequestAccessAndMcpCallRejectsRetiredArgsJsonKey() {
    McpConnectionStore connections = mock(McpConnectionStore.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    when(connections.discover(LEASE, null))
        .thenReturn(List.of(new McpToolCatalog("conn-1", "Linear", "linear", false, List.of())));

    ToolSearch discover =
        new ToolSearch(
            new com.donts.backend.agent.infrastructure.engine.mcp.McpToolDirectory(
                connections, fence),
            null,
            Schedulers.immediate());
    Toolkit discoverKit = discover.toolkit(LEASE, java.util.Set.of(AgentToolNames.MCP_CALL), false);
    ToolResultBlock discovered =
        discoverKit
            .getTool(AgentToolNames.TOOL_SEARCH)
            .callAsync(
                ToolCallParam.builder()
                    .toolUseBlock(
                        ToolUseBlock.builder()
                            .id("disc-1")
                            .name(AgentToolNames.TOOL_SEARCH)
                            .input(Map.of("query", "Linear"))
                            .build())
                    .input(Map.of("query", "Linear"))
                    .build())
            .block();
    assertThat(discovered.getOutput().toString()).contains("Linear", "request_access", "mcp_call");

    McpGateway gateway = mock(McpGateway.class);
    McpCallToolHandler mcpCall =
        new McpCallToolHandler(
            connections,
            gateway,
            fence,
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            mock(ApprovalService.class),
            mock(McpBusinessAccess.class),
            mock(McpAccessRequests.class),
            Schedulers.immediate());
    Toolkit callKit = mcpCall.toolkit(LEASE, ApprovalMode.DEFAULT, null);
    Map<String, Object> retiredInput =
        Map.of(
            "mode", "query", "connectionId", "conn-1", "toolName", "list_issues", "argsJson", "{}");
    assertThatThrownBy(
            () ->
                callKit
                    .getTool(AgentToolNames.MCP_CALL)
                    .callAsync(
                        ToolCallParam.builder()
                            .toolUseBlock(
                                ToolUseBlock.builder()
                                    .id("call-bad-mcp")
                                    .name(AgentToolNames.MCP_CALL)
                                    .input(retiredInput)
                                    .build())
                            .input(retiredInput)
                            .build())
                    .block())
        .isInstanceOfSatisfying(
            BusinessException.class,
            ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verifyNoInteractions(gateway);
  }
}
