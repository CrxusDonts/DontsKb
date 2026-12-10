package com.donts.backend.agent.infrastructure.engine.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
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
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.infrastructure.engine.capture.CreateCaptureTool;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.InMemoryAgentStateStore;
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
import org.mockito.ArgumentCaptor;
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

  @Test
  void captureWriteAndApprovalResumptionPreserveRealObjectTitlesWithoutOverwriting() {
    RunLease lease = lease();

    // 1. capture(action=promote) 使用新文档真实标题而非动作动词名；trash 已有句柄时直接复用不覆写标题。
    CaptureManageApi captureManage = mock(CaptureManageApi.class);
    ApprovalService approvals = mock(ApprovalService.class);
    ConversationStore conversations = mock(ConversationStore.class);
    CaptureDetail existingCap =
        CaptureDetail.builder()
            .id("cap-300")
            .title("原始灵感")
            .displayTitle("原始灵感")
            .revision(2L)
            .build();
    when(captureManage.get(OWNER, "cap-300")).thenReturn(existingCap);

    OperationReceipt promoteReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.SYSTEM_ACTION.getCode())
            .targetId("doc-promoted")
            .operationId("prop-promote")
            .revision(1L)
            .changedBlockIds(List.of())
            .build();
    when(approvals.createAutoApprovedSystemAction(eq(lease), eq("call-promote"), any()))
        .thenReturn(promoteReceipt);
    when(conversations.findReferenceHandle(
            OWNER, CONV, "document", new DocumentRef("doc-promoted", 1L).objectKey()))
        .thenReturn(Optional.of("d7"));

    CaptureToolHandler handler =
        new CaptureToolHandler(captureManage, approvals, providerOf(conversations));
    ToolCall promoteCall =
        new ToolCall(
            lease,
            "call-promote",
            AgentToolNames.CAPTURE,
            "hash-p",
            Instant.now().plusSeconds(30),
            () -> true,
            null,
            ApprovalMode.BYPASS);
    ToolOutcome<Object> promoteOut =
        handler.invoke(
            Map.of("action", "promote", "captureId", "cap-300", "title", "正式架构文章"), promoteCall);
    assertThat(promoteOut).isInstanceOf(ToolOutcome.Succeeded.class);
    @SuppressWarnings("unchecked")
    Map<String, Object> promoteBody =
        (Map<String, Object>) ((ToolOutcome.Succeeded<?>) promoteOut).value();
    assertThat(promoteBody)
        .containsEntry("handle", "d7")
        .containsEntry("refLink", "dontskb-ref:d7");
    ArgumentCaptor<WorkRefSummary> promoteCap = ArgumentCaptor.forClass(WorkRefSummary.class);
    verify(conversations).upsertReference(eq(OWNER), eq(CONV), promoteCap.capture());
    assertThat(promoteCap.getValue().title()).isEqualTo("正式架构文章");

    ConversationStore trashConv = mock(ConversationStore.class);
    OperationReceipt trashReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.SYSTEM_ACTION.getCode())
            .targetId("cap-300")
            .operationId("prop-trash")
            .revision(3L)
            .changedBlockIds(List.of())
            .build();
    when(approvals.createAutoApprovedSystemAction(eq(lease), eq("call-trash"), any()))
        .thenReturn(trashReceipt);
    when(trashConv.findReferenceHandle(
            OWNER, CONV, "capture", new CaptureRef("cap-300", 3L).objectKey()))
        .thenReturn(Optional.of("c9"));
    CaptureToolHandler trashHandler =
        new CaptureToolHandler(captureManage, approvals, providerOf(trashConv));
    ToolCall trashCall =
        new ToolCall(
            lease,
            "call-trash",
            AgentToolNames.CAPTURE,
            "hash-t",
            Instant.now().plusSeconds(30),
            () -> true,
            null,
            ApprovalMode.BYPASS);
    trashHandler.invoke(Map.of("action", "trash", "captureId", "cap-300"), trashCall);
    verify(trashConv, never()).upsertReference(eq(OWNER), eq(CONV), any());

    // 2. ApprovalResumption 审批恢复：已登记句柄不覆写标题；未登记新文档优先取入参 title。
    ApprovalStore approvalStore = mock(ApprovalStore.class);
    ConversationStore resumeConv = mock(ConversationStore.class);
    InMemoryAgentStateStore stateStore = new InMemoryAgentStateStore();
    ToolUseBlock editCall =
        ToolUseBlock.builder()
            .id("call-edit-res")
            .name(AgentToolNames.EDIT_DOC)
            .input(Map.of("documentId", "doc-existing"))
            .state(ToolCallState.SUBMITTED)
            .build();
    ToolUseBlock createCall =
        ToolUseBlock.builder()
            .id("call-create-res")
            .name(AgentToolNames.WRITE_DOC)
            .input(Map.of("title", "审批通过的新文", "markdown", "# 标题"))
            .state(ToolCallState.SUBMITTED)
            .build();
    Msg assistant =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .name("DontsKb")
            .content(List.of(editCall, createCall))
            .build();
    stateStore.save(
        OWNER,
        lease.runId(),
        "agent_state",
        AgentState.builder().context(List.of(assistant)).build());
    OperationReceipt editReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_EDIT.getCode())
            .targetId("doc-existing")
            .operationId("op-e")
            .revision(5L)
            .changedBlockIds(List.of())
            .build();
    OperationReceipt createReceipt =
        OperationReceipt.builder()
            .action(ProposalKind.DOCUMENT_CREATE.getCode())
            .targetId("doc-new")
            .operationId("op-c")
            .revision(1L)
            .changedBlockIds(List.of())
            .build();
    when(approvalStore.resolutions(lease))
        .thenReturn(
            List.of(
                new ProposalResolution("call-edit-res", 1L, "applied", editReceipt, null),
                new ProposalResolution("call-create-res", 1L, "applied", createReceipt, null)));
    when(resumeConv.findReferenceHandle(
            OWNER, CONV, "document", new DocumentRef("doc-existing", 5L).objectKey()))
        .thenReturn(Optional.of("d1"));
    when(resumeConv.findReferenceHandle(
            OWNER, CONV, "document", new DocumentRef("doc-new", 1L).objectKey()))
        .thenReturn(Optional.empty())
        .thenReturn(Optional.of("d2"));

    ApprovalResumption resumption = new ApprovalResumption(approvalStore, providerOf(resumeConv));
    List<Msg> resumed = resumption.input(lease, stateStore, List.of());
    assertThat(resumed).hasSize(1);
    List<ToolResultBlock> results =
        resumed.getFirst().getContent().stream().map(ToolResultBlock.class::cast).toList();
    assertThat(((TextBlock) results.get(0).getOutput().getFirst()).getText())
        .contains("\"handle\":\"d1\"", "\"refLink\":\"dontskb-ref:d1\"");
    assertThat(((TextBlock) results.get(1).getOutput().getFirst()).getText())
        .contains("\"handle\":\"d2\"", "\"refLink\":\"dontskb-ref:d2\"");
    ArgumentCaptor<WorkRefSummary> resumeCap = ArgumentCaptor.forClass(WorkRefSummary.class);
    verify(resumeConv).upsertReference(eq(OWNER), eq(CONV), resumeCap.capture());
    assertThat(resumeCap.getValue().title()).isEqualTo("审批通过的新文");
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }
}
