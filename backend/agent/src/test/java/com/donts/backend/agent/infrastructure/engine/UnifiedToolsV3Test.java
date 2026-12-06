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
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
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
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.mcp.McpCallToolHandler;
import com.donts.backend.agent.infrastructure.engine.mcp.McpDiscoverToolHandler;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedReadRefTool;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureSearchApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.google.common.base.Utf8;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

/** Task 7 统一高组合原语工具（search / read_ref / create_capture / mcp_discover / mcp_call）核心契约单测。 */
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

    UnifiedSearchTool tool = new UnifiedSearchTool(knowledgeSearch, captureProvider, openReference);
    UnifiedSearchTool.Input input = tool.schema(false).decode(Map.of("query", "架构"));
    ToolCall call =
        ToolCall.builder()
            .lease(LEASE)
            .callId("c1")
            .toolName(AgentToolNames.SEARCH)
            .inputHash("h1")
            .active(() -> true)
            .build();
    ToolOutcome<List<UnifiedSearchTool.Candidate>> outcome = tool.invoke(input, call);

    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    List<UnifiedSearchTool.Candidate> hits =
        ((ToolOutcome.Succeeded<List<UnifiedSearchTool.Candidate>>) outcome).value();
    assertThat(hits).hasSize(3);
    assertThat(hits)
        .extracting(UnifiedSearchTool.Candidate::kind)
        .containsExactly("document", "capture", "reference:material");
    assertThat(hits.get(1).sourceUrl()).isEqualTo("https://example.org/arch");
    assertThat(hits.get(2).sourceUrl()).isEqualTo("https://example.org/research");
  }

  @Test
  void unifiedReadRefBoundsUtf8To16KiBAndPreservesSourceUrl() {
    OpenReference openReference = mock(OpenReference.class);
    KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
    TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    ConversationDocumentReads documentReads = mock(ConversationDocumentReads.class);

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
        new UnifiedReadRefTool(openReference, materials, materialStore, knowledge, documentReads);
    UnifiedReadRefTool.Input input = tool.schema(false).decode(Map.of("captureId", captureId));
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
  void createCaptureWritesDirectlyInBypassAndSuspendsInDefaultMode() {
    CaptureAgentApi captures = mock(CaptureAgentApi.class);
    ApprovalService approvals = mock(ApprovalService.class);
    CreateCaptureTool tool = new CreateCaptureTool(captures, approvals, Schedulers.immediate());

    OperationReceipt receipt =
        OperationReceipt.builder()
            .action("capture_note")
            .targetId("cap-1")
            .operationId("op-1")
            .revision(1L)
            .resultHash("hash")
            .changedBlockIds(List.of())
            .build();
    ProposalSummary appliedSummary =
        ProposalSummary.builder()
            .id("prop-1")
            .taskId(LEASE.taskId())
            .kind(ProposalKind.CAPTURE_NOTE.getCode())
            .targetId("cap-1")
            .baseRevision(0L)
            .goalRevision(1L)
            .summary("收集")
            .digest("dig")
            .status(ProposalStatus.APPLIED.getCode())
            .receipt(receipt)
            .build();
    CaptureAgentApi.Note note = new CaptureAgentApi.Note("灵感", "一条纯文字灵感");
    when(captures.validateNote("灵感", "一条纯文字灵感")).thenReturn(note);
    ProposalSummary pendingSummary =
        appliedSummary.toBuilder().status(ProposalStatus.PENDING.getCode()).receipt(null).build();
    when(approvals.prepareCapture(LEASE, "call-bypass", note)).thenReturn(pendingSummary);
    when(approvals.tryAutoCapture(LEASE, "prop-1", true)).thenReturn(true);
    when(approvals.inspect("owner-1", "prop-1")).thenReturn(appliedSummary);

    Toolkit bypassKit = tool.toolkit(LEASE, ApprovalMode.BYPASS);
    Map<String, Object> args = Map.of("title", "灵感", "text", "一条纯文字灵感");
    ToolResultBlock direct =
        bypassKit
            .getTool(AgentToolNames.CREATE_CAPTURE)
            .callAsync(
                ToolCallParam.builder()
                    .toolUseBlock(
                        ToolUseBlock.builder()
                            .id("call-bypass")
                            .name(AgentToolNames.CREATE_CAPTURE)
                            .input(args)
                            .build())
                    .input(args)
                    .build())
            .block();
    assertThat(direct.getOutput().toString()).contains("\"status\":\"applied\"", "cap-1");

    when(approvals.prepareCapture(LEASE, "call-default", note)).thenReturn(pendingSummary);
    when(approvals.tryAutoCapture(LEASE, "prop-1", false)).thenReturn(false);
    Toolkit defaultKit = tool.toolkit(LEASE, ApprovalMode.DEFAULT);
    assertThatThrownBy(
            () ->
                defaultKit
                    .getTool(AgentToolNames.CREATE_CAPTURE)
                    .callAsync(
                        ToolCallParam.builder()
                            .toolUseBlock(
                                ToolUseBlock.builder()
                                    .id("call-default")
                                    .name(AgentToolNames.CREATE_CAPTURE)
                                    .input(args)
                                    .build())
                            .input(args)
                            .build())
                    .block())
        .isInstanceOf(ToolSuspendException.class);
  }

  @Test
  void mcpDiscoverHintsRequestAccessAndMcpCallRejectsRetiredArgsJsonKey() {
    McpConnectionStore connections = mock(McpConnectionStore.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    when(connections.scopes(LEASE)).thenReturn(List.of());
    when(connections.list("owner-1"))
        .thenReturn(
            List.of(
                McpConnectionView.builder()
                    .id("conn-1")
                    .name("Linear")
                    .profile("linear")
                    .endpoint("https://mcp.linear.app")
                    .build()));

    McpDiscoverToolHandler discover =
        new McpDiscoverToolHandler(connections, fence, Schedulers.immediate());
    Toolkit discoverKit = discover.toolkit(LEASE);
    ToolResultBlock discovered =
        discoverKit
            .getTool(AgentToolNames.MCP_DISCOVER)
            .callAsync(
                ToolCallParam.builder()
                    .toolUseBlock(
                        ToolUseBlock.builder()
                            .id("disc-1")
                            .name(AgentToolNames.MCP_DISCOVER)
                            .input(Map.of())
                            .build())
                    .input(Map.of())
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
