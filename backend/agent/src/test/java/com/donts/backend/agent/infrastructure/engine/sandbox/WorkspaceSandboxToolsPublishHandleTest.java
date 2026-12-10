package com.donts.backend.agent.infrastructure.engine.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.CitationHandleResolver;
import com.donts.backend.agent.application.conversation.CitationRewritingStreamSink;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.systemtools.CaptureToolHandler;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.scheduler.Schedulers;

/** 验证 publish_output / write_doc / create_capture / capture 返回会话短句柄并立即可被 dontskb-ref 实时解析。 */
class WorkspaceSandboxToolsPublishHandleTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "conv-1";
  private static final String TASK = "task-publish-1";

  private static RunLease lease() {
    return RunLease.builder()
        .runId("run-1")
        .taskId(TASK)
        .conversationId(CONV)
        .ownerId(OWNER)
        .sessionDigest("sess-1")
        .fencing(1L)
        .goalRevision(1L)
        .build();
  }

  @Test
  void publishOutputReturnsHandleAndStreamsCanonicalInlineRefImmediately() throws Exception {
    RunLease lease = lease();
    WorkspaceOutputs outputs = mock(WorkspaceOutputs.class);
    ConversationStore conversations = mock(ConversationStore.class);
    DemandSandbox demandSandbox = mock(DemandSandbox.class);
    E2bRunSession runSession = mock(E2bRunSession.class);
    FencedSandbox remote = mock(FencedSandbox.class);

    byte[] htmlBytes = "<html><body>Report</body></html>".getBytes(StandardCharsets.UTF_8);
    WorkspaceOutputView published =
        WorkspaceOutputView.builder()
            .id("out-42")
            .relativePath("outputs/report.html")
            .workspacePath("outputs/report.html")
            .fileName("report.html")
            .role(WorkspaceOutputs.ROLE_OUTPUT)
            .contentType("text/html")
            .size(htmlBytes.length)
            .sha256("sha-42")
            .assetId("asset-42")
            .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
            .version(1)
            .createdAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .build();
    OutputRef outRef = new OutputRef(TASK, "out-42", 1, "sha-42", "outputs/report.html");
    WorkRefSummary outSummary =
        WorkRefSummary.builder()
            .ref(outRef)
            .title("report.html")
            .versionLabel("v1")
            .status("output")
            .sourceTaskId(TASK)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();

    when(demandSandbox.session()).thenReturn(runSession);
    when(runSession.sandbox()).thenReturn(remote);
    when(runSession.getRun())
        .thenReturn(SandboxRun.builder().id("srun-1").taskId(TASK).goalRevision(1L).build());
    when(remote.downloadFile("outputs/report.html")).thenReturn(htmlBytes);
    when(outputs.publishExplicit(lease, "srun-1", "outputs/report.html", htmlBytes))
        .thenReturn(published);

    AtomicReference<String> allocatedHandle = new AtomicReference<>();
    when(conversations.findReferenceHandle(OWNER, CONV, "output", outRef.objectKey()))
        .thenAnswer(inv -> Optional.ofNullable(allocatedHandle.get()));
    when(conversations.findReferenceByHandle(OWNER, CONV, "o3"))
        .thenAnswer(
            inv ->
                "o3".equals(allocatedHandle.get())
                    ? Optional.of(new IndexedWorkRef("row-o3", "o3", outSummary))
                    : Optional.empty());
    // 模拟兜底 upsertReference 登记并签发 o3（当持久化层未先写入时）。
    org.mockito.Mockito.doAnswer(
            inv -> {
              allocatedHandle.set("o3");
              return null;
            })
        .when(conversations)
        .upsertReference(eq(OWNER), eq(CONV), any(WorkRefSummary.class));

    WorkspaceSandboxTools tools =
        new WorkspaceSandboxTools(outputs, Schedulers.immediate(), providerOf(conversations));
    Toolkit toolkit = new Toolkit();
    tools.attach(toolkit, lease, demandSandbox, () -> true, Set.of(AgentToolNames.PUBLISH_OUTPUT));

    ToolUseBlock call =
        ToolUseBlock.builder()
            .id("call-pub-1")
            .name(AgentToolNames.PUBLISH_OUTPUT)
            .input(Map.of("sandboxPath", "outputs/report.html"))
            .build();
    ToolResultBlock result =
        toolkit
            .getTool(AgentToolNames.PUBLISH_OUTPUT)
            .callAsync(ToolCallParam.builder().toolUseBlock(call).input(call.getInput()).build())
            .block();

    assertThat(result).isNotNull();
    String json = ((TextBlock) result.getOutput().getFirst()).getText();
    @SuppressWarnings("unchecked")
    Map<String, Object> parsed = JsonUtils.fromJson(json, Map.class);
    assertThat(parsed)
        .containsEntry("handle", "o3")
        .containsEntry("refLink", "dontskb-ref:o3")
        .containsEntry("id", "out-42")
        .containsEntry("fileName", "report.html");
    verify(conversations).upsertReference(eq(OWNER), eq(CONV), any(WorkRefSummary.class));

    // 紧接着流式输出中使用刚返回的 o3，应立即解析为规范 URI。
    CitationHandleResolver resolver =
        new CitationHandleResolver(conversations, null, null, null, null);
    StringBuilder emitted = new StringBuilder();
    CitationRewritingStreamSink sink =
        new CitationRewritingStreamSink(
            new StreamSink() {
              @Override
              public void accept(String text) {
                emitted.append(text);
              }

              @Override
              public void thinking(String text) {}

              @Override
              public void boundary() {}
            },
            resolver.liveResolver(lease),
            resolver.liveInlineRefResolver(lease));
    sink.accept("详见 [report.html](dontskb-ref:o");
    sink.accept("3)。");
    sink.boundary();

    assertThat(emitted.toString())
        .isEqualTo("详见 [report.html](dontskb-ref:output:" + TASK + "/out-42)。");
  }

  @Test
  void writeDocAndCreateCaptureAndCaptureGetReturnShortHandles() {
    RunLease lease = lease();

    // 1. write_doc 成功直写返回 d4 句柄。
    DocumentAuthoringService authoring = mock(DocumentAuthoringService.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(eq(lease), any()))
        .thenAnswer(inv -> ((java.util.function.Supplier<?>) inv.getArgument(1)).get());
    ConversationDocumentReads docReads = mock(ConversationDocumentReads.class);
    when(authoring.write(eq(lease), eq("call-w1"), any(), eq(ApprovalMode.BYPASS), eq(null)))
        .thenReturn(
            new DocumentWriteResult.Applied("doc-100", 1L, "设计稿", List.of("b1"), List.of()));
    when(docReads.record(lease, "doc-100", "设计稿", 1L)).thenReturn("d4");

    DocumentAuthoringTools docTools =
        new DocumentAuthoringTools(
            authoring, mock(KnowledgeApi.class), fence, docReads, Schedulers.immediate());
    Toolkit docToolkit = docTools.toolkit(lease, () -> true, ApprovalMode.BYPASS, null, null);
    ToolUseBlock writeCall =
        ToolUseBlock.builder()
            .id("call-w1")
            .name(AgentToolNames.WRITE_DOC)
            .input(Map.of("title", "设计稿", "markdown", "# 设计稿"))
            .build();
    ToolResultBlock writeResult =
        docToolkit
            .getTool(AgentToolNames.WRITE_DOC)
            .callAsync(
                ToolCallParam.builder().toolUseBlock(writeCall).input(writeCall.getInput()).build())
            .block();
    String writeJson = ((TextBlock) writeResult.getOutput().getFirst()).getText();
    assertThat(writeJson).contains("\"handle\":\"d4\"", "\"refLink\":\"dontskb-ref:d4\"");

    // 2. create_capture 直写返回 c2 句柄。
    CaptureAgentApi captureApi = mock(CaptureAgentApi.class);
    ApprovalService approvals = mock(ApprovalService.class);
    ConversationStore conversations = mock(ConversationStore.class);
    CaptureAgentApi.Note note = new CaptureAgentApi.Note("灵感", "正文");
    when(captureApi.validateNote("灵感", "正文")).thenReturn(note);
    ProposalSummary pending =
        ProposalSummary.builder()
            .id("prop-c2")
            .taskId(TASK)
            .kind(ProposalKind.CAPTURE_NOTE.getCode())
            .status("pending")
            .goalRevision(1L)
            .build();
    OperationReceipt capReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.CAPTURE_NOTE.getCode())
            .targetId("cap-200")
            .operationId("prop-c2")
            .revision(1L)
            .changedBlockIds(List.of())
            .build();
    ProposalSummary appliedCap = pending.toBuilder().status("applied").receipt(capReceipt).build();
    when(approvals.prepareCapture(lease, "call-c2", note)).thenReturn(pending);
    when(approvals.tryAutoCapture(lease, "prop-c2", true)).thenReturn(true);
    when(approvals.inspect(OWNER, "prop-c2")).thenReturn(appliedCap);
    when(conversations.findReferenceHandle(
            OWNER, CONV, "capture", new CaptureRef("cap-200", 1L).objectKey()))
        .thenReturn(Optional.of("c2"));

    CreateCaptureTool captureTool =
        new CreateCaptureTool(
            captureApi, approvals, Schedulers.immediate(), providerOf(conversations));
    Toolkit capToolkit = captureTool.toolkit(lease, ApprovalMode.BYPASS);
    ToolUseBlock capCall =
        ToolUseBlock.builder()
            .id("call-c2")
            .name(AgentToolNames.CREATE_CAPTURE)
            .input(Map.of("title", "灵感", "text", "正文"))
            .build();
    ToolResultBlock capResult =
        capToolkit
            .getTool(AgentToolNames.CREATE_CAPTURE)
            .callAsync(
                ToolCallParam.builder().toolUseBlock(capCall).input(capCall.getInput()).build())
            .block();
    String capJson = ((TextBlock) capResult.getOutput().getFirst()).getText();
    assertThat(capJson).contains("\"handle\":\"c2\"", "\"refLink\":\"dontskb-ref:c2\"");

    // 3. capture(action=get) 返回 metadata.handle = c2。
    CaptureManageApi captureManage = mock(CaptureManageApi.class);
    CaptureDetail detail =
        CaptureDetail.builder().id("cap-200").title("灵感").displayTitle("灵感").revision(1L).build();
    when(captureManage.get(OWNER, "cap-200")).thenReturn(detail);
    CaptureToolHandler handler =
        new CaptureToolHandler(captureManage, approvals, providerOf(conversations));
    ToolCall call =
        new ToolCall(
            lease,
            "call-get-1",
            AgentToolNames.CAPTURE,
            "hash-1",
            Instant.now().plusSeconds(30),
            () -> true,
            null,
            ApprovalMode.BYPASS);
    ToolOutcome<Object> outcome =
        handler.invoke(Map.of("action", "get", "captureId", "cap-200"), call);
    assertThat(outcome).isInstanceOf(ToolOutcome.Succeeded.class);
    ToolOutcome.Succeeded<?> ok = (ToolOutcome.Succeeded<?>) outcome;
    assertThat(ok.metadata())
        .containsEntry("handle", "c2")
        .containsEntry("refLink", "dontskb-ref:c2");
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }
}
