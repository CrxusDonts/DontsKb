package com.donts.backend.agent.application.systemtools;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.api.WorkspaceActivityPort;
import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.SystemActionExecutorRegistry;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.SystemActionChange;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.SearchCandidate;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.ToolTracePreview;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.blog.api.BlogManageApi;
import com.donts.backend.blog.api.BlogManageApi.PostDetail;
import com.donts.backend.capture.api.CaptureManageApi;
import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CaptureStatsSummary;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeManageApi;
import com.donts.backend.knowledge.api.dto.NavigationStateView;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class SystemToolsAndProposalsTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .conversationId("conv-1")
          .taskId("task-1")
          .runId("run-1")
          .fencing(1L)
          .goalRevision(1L)
          .sessionDigest("digest-1")
          .build();

  private static ToolCall call(String toolName, ApprovalMode mode) {
    return ToolCall.builder()
        .lease(LEASE)
        .callId("call-1")
        .toolName(toolName)
        .inputHash("hash-1")
        .approvalMode(mode)
        .active(() -> true)
        .build();
  }

  private static ProposalSummary pendingProposal(String id, String summary) {
    return ProposalSummary.builder()
        .id(id)
        .taskId(LEASE.taskId())
        .kind(ProposalKind.SYSTEM_ACTION.getCode())
        .targetId("target-1")
        .baseRevision(0L)
        .goalRevision(1L)
        .summary(summary)
        .digest("a".repeat(64))
        .status("pending")
        .expiresAt(Instant.now().plusSeconds(3600))
        .build();
  }

  private static OperationReceipt appliedReceipt(String targetId) {
    return OperationReceipt.builder()
        .action(ProposalKind.SYSTEM_ACTION.getCode())
        .targetId(targetId)
        .operationId("prop-1")
        .revision(2L)
        .resultHash("b".repeat(64))
        .changedBlockIds(List.of())
        .build();
  }

  @Test
  void toolCatalogExposesOnlyCurrentPrimitives() {
    assertThat(AgentToolNames.MANDATORY_CORE_NAMES)
        .hasSize(10)
        .contains(
            AgentToolNames.CAPTURE,
            AgentToolNames.MANAGE_DOC,
            AgentToolNames.MANAGE_BLOG,
            AgentToolNames.WORKSPACE)
        .doesNotContain("create_capture");
    assertThat(AgentToolNames.CORE_NAMES).hasSize(13);
    assertThat(TaskToolCatalog.NON_SANDBOX_TOOLS).hasSize(19);
    assertThat(TaskToolCatalog.allows(AgentToolNames.CAPTURE)).isTrue();
    assertThat(TaskToolCatalog.allows(AgentToolNames.MANAGE_DOC)).isTrue();
    assertThat(TaskToolCatalog.allows(AgentToolNames.MANAGE_BLOG)).isTrue();
    assertThat(TaskToolCatalog.allows(AgentToolNames.WORKSPACE)).isTrue();
    assertThat(TaskToolCatalog.allows("create_capture")).isFalse();

    assertThat(AgentToolCatalog.resolve(AgentToolNames.CAPTURE).displayLabel()).isEqualTo("管理收集箱");
    assertThat(AgentToolCatalog.resolve(AgentToolNames.MANAGE_DOC).displayLabel())
        .isEqualTo("管理文档");
    assertThat(AgentToolCatalog.resolve(AgentToolNames.MANAGE_BLOG).displayLabel())
        .isEqualTo("管理博客与分享");
    assertThat(AgentToolCatalog.resolve(AgentToolNames.WORKSPACE).displayLabel())
        .isEqualTo("管理工作区");

    assertThat(
            ToolTracePreview.inputPreview(
                AgentToolNames.MANAGE_BLOG, Map.of("action", "publish", "title", "发布文章")))
        .isEqualTo("publish · 发布文章");
  }

  @Test
  void proposalDecisionsHardBlocksAutoApprovalWhenRequiresExplicitApprovalIsTrue() {
    ApprovalStore store = mock(ApprovalStore.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    TaskFence fence = mock(TaskFence.class);
    when(fence.fenced(any(), any())).thenAnswer(inv -> ((Supplier<?>) inv.getArgument(1)).get());
    ProposalDecisions decisions =
        new ProposalDecisions(
            store,
            mock(),
            mock(),
            mock(),
            mock(),
            mock(),
            identity,
            fence,
            new SystemActionExecutorRegistry(List.of()));

    SystemActionDetail highRisk =
        SystemActionDetail.builder()
            .domain(SystemActionDetail.DOMAIN_BLOG)
            .action("publish")
            .title("公开发布博客文章")
            .summary("公开发布文章")
            .riskLevel(SystemActionDetail.RISK_HIGH)
            .requiresExplicitApproval(true)
            .changes(List.of(new SystemActionChange("公开状态", "未发布", "published")))
            .build();
    SystemActionPayload payload = new SystemActionPayload(highRisk, "doc-1", Map.of());

    assertThatThrownBy(() -> decisions.createAutoApprovedSystemAction(LEASE, "call-1", payload))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
    verify(store, never()).prepare(any());
  }

  @Test
  void manageBlogEnforcesExplicitApprovalForPublishAndShareCreateEvenInBypassMode() {
    BlogManageApi blog = mock(BlogManageApi.class);
    ApprovalService approvals = mock(ApprovalService.class);
    PostDetail postDetail =
        PostDetail.builder()
            .documentId("doc-1")
            .sourceTitle("架构笔记")
            .sourceRevision(3L)
            .siteConfigured(true)
            .sitePublished(true)
            .build();
    when(blog.getPost("owner-1", "doc-1")).thenReturn(postDetail);
    when(approvals.prepareSystemAction(eq(LEASE), eq("call-1"), any()))
        .thenReturn(pendingProposal("prop-pub", "公开发布博客文章"));
    when(approvals.createAutoApprovedSystemAction(eq(LEASE), eq("call-1"), any()))
        .thenReturn(appliedReceipt("doc-1"));

    ManageBlogToolHandler handler = new ManageBlogToolHandler(blog, approvals);
    assertThatThrownBy(
            () ->
                handler.inputSchema(false).decode(Map.of("action", "share_create", "postId", "p")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                handler
                    .inputSchema(false)
                    .decode(Map.of("action", "publish", "documentId", "d", "baseRevision", 1.9)))
        .isInstanceOf(IllegalArgumentException.class);

    // 1. publish in BYPASS mode MUST still suspend for explicit human approval!
    ToolOutcome<Object> publishOutcome =
        handler.invoke(
            Map.of("action", "publish", "documentId", "doc-1", "slug", "arch-note"),
            call(AgentToolNames.MANAGE_BLOG, ApprovalMode.BYPASS));
    assertThat(publishOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    verify(approvals, never()).createAutoApprovedSystemAction(any(), any(), any());
    ArgumentCaptor<SystemActionPayload> pubCaptor =
        ArgumentCaptor.forClass(SystemActionPayload.class);
    verify(approvals).prepareSystemAction(eq(LEASE), eq("call-1"), pubCaptor.capture());
    assertThat(pubCaptor.getValue().detail().requiresExplicitApproval()).isTrue();
    assertThat(pubCaptor.getValue().detail().riskLevel()).isEqualTo(SystemActionDetail.RISK_HIGH);

    // 2. share_create in BYPASS mode MUST still suspend for explicit human approval!
    ToolOutcome<Object> shareOutcome =
        handler.invoke(
            Map.of("action", "share_create", "documentId", "doc-1"),
            call(AgentToolNames.MANAGE_BLOG, ApprovalMode.BYPASS));
    assertThat(shareOutcome).isInstanceOf(ToolOutcome.AwaitingDecision.class);
    verify(approvals, never()).createAutoApprovedSystemAction(any(), any(), any());

    // 3. Reversible unpublish in BYPASS mode auto-approves cleanly!
    ToolOutcome<Object> unpublishOutcome =
        handler.invoke(
            Map.of("action", "unpublish", "documentId", "doc-1"),
            call(AgentToolNames.MANAGE_BLOG, ApprovalMode.BYPASS));
    assertThat(unpublishOutcome).isInstanceOf(ToolOutcome.Succeeded.class);
    verify(approvals).createAutoApprovedSystemAction(eq(LEASE), eq("call-1"), any());
  }

  @Test
  void captureAndManageDocAndWorkspaceEnforceReadWriteSeparationAndSecurityRedLines() {
    CaptureManageApi captures = mock(CaptureManageApi.class);
    KnowledgeManageApi knowledgeManage = mock(KnowledgeManageApi.class);
    KnowledgeApi knowledge = mock(KnowledgeApi.class);
    AccountPreferencesApi prefs = mock(AccountPreferencesApi.class);
    AgentSkills skills = mock(AgentSkills.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ScheduleStore schedules = mock(ScheduleStore.class);
    ApprovalService approvals = mock(ApprovalService.class);
    @SuppressWarnings("unchecked")
    ObjectProvider<WorkspaceActivityPort> activityProvider = mock(ObjectProvider.class);

    when(captures.stats("owner-1")).thenReturn(new CaptureStatsSummary(5, 1, 2, 0));
    when(captures.get("owner-1", "cap-1"))
        .thenReturn(CaptureDetail.builder().id("cap-1").displayTitle("读书摘录").revision(1L).build());
    when(knowledge.readSnapshot("owner-1", "doc-1"))
        .thenReturn(
            DocumentSnapshot.builder()
                .id("doc-1")
                .title("测试文档")
                .revision(2L)
                .tags(List.of())
                .build());
    when(knowledgeManage.navigationState("owner-1"))
        .thenReturn(new NavigationStateView(List.of(), List.of()));
    when(prefs.getPreferences("owner-1"))
        .thenReturn(new PreferencesView("system", "sans", "standard"));
    when(prefs.validateUpdate(any())).thenAnswer(inv -> inv.getArgument(0));
    when(schedules.accountSchedules("owner-1", 1, 20))
        .thenReturn(new PageResult<>(List.of(), 0, 1, 20));
    when(approvals.prepareSystemAction(eq(LEASE), eq("call-1"), any()))
        .thenReturn(pendingProposal("prop-sys", "系统操作"));
    when(approvals.createAutoApprovedSystemAction(eq(LEASE), eq("call-1"), any()))
        .thenReturn(appliedReceipt("target-1"));

    CaptureToolHandler captureTool = new CaptureToolHandler(captures, approvals);
    ManageDocToolHandler docTool = new ManageDocToolHandler(knowledgeManage, knowledge, approvals);
    var references = mock(OpenReference.class);
    WorkspaceToolHandler workspaceTool =
        new WorkspaceToolHandler(
            activityProvider,
            knowledgeManage,
            prefs,
            skills,
            conversations,
            schedules,
            references,
            approvals);

    var recent =
        VisibleWorkRef.builder()
            .handle("d1")
            .ref(new DocumentRef("private-doc-id", 4L))
            .sourceTaskId("private-task")
            .title("设计")
            .build();
    when(references.search(LEASE, null, WorkRefType.DOCUMENT, 10)).thenReturn(List.of(recent));
    var listArgs =
        workspaceTool
            .inputSchema(true)
            .decode(Map.of("action", "references_list", "refType", "document"));
    var listed =
        (ToolOutcome.Succeeded<Object>)
            workspaceTool.invoke(listArgs, call("workspace", ApprovalMode.DEFAULT));
    assertThat(listed.value()).isEqualTo(List.of(SearchCandidate.fromReference(recent)));
    assertThat(listed.value().toString())
        .contains("d1", "设计")
        .doesNotContain("private-doc-id", "private-task");

    // Reads execute directly without proposals
    assertThat(captureTool.invoke(Map.of("action", "stats"), call("capture", ApprovalMode.DEFAULT)))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            workspaceTool.invoke(
                Map.of("action", "navigation"), call("workspace", ApprovalMode.DEFAULT)))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    verify(approvals, never()).prepareSystemAction(any(), any(), any());

    // Reversible writes suspend in DEFAULT and auto-approve in BYPASS
    var create = Map.<String, Object>of("action", "create", "rawText", "一条纯文字灵感");
    assertThat(captureTool.invoke(create, call("capture", ApprovalMode.DEFAULT)))
        .isInstanceOf(ToolOutcome.AwaitingDecision.class);
    assertThat(captureTool.invoke(create, call("capture", ApprovalMode.BYPASS)))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            captureTool.invoke(
                Map.of("action", "trash", "captureId", "cap-1"),
                call("capture", ApprovalMode.DEFAULT)))
        .isInstanceOf(ToolOutcome.AwaitingDecision.class);
    assertThat(
            docTool.invoke(
                Map.of("action", "favorite", "documentId", "doc-1", "favorite", true),
                call("manage_doc", ApprovalMode.BYPASS)))
        .isInstanceOf(ToolOutcome.Succeeded.class);
    assertThat(
            workspaceTool.invoke(
                Map.of("action", "preferences_update", "theme", "dark"),
                call("workspace", ApprovalMode.BYPASS)))
        .isInstanceOf(ToolOutcome.Succeeded.class);

    assertThat(captureTool.inputSchema(true).decode(Map.of("action", "get", "captureId", "c")))
        .containsEntry("captureId", "c");
    assertThatThrownBy(() -> captureTool.inputSchema(true).decode(create))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> docTool.inputSchema(true).decode(Map.of("action", "trash", "documentId", "d")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                workspaceTool
                    .inputSchema(true)
                    .decode(Map.of("action", "preferences_update", "theme", "dark")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(
            () ->
                docTool
                    .inputSchema(true)
                    .decode(Map.of("action", "trash_list", "page", 1L + Integer.MAX_VALUE)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(
            docTool
                .inputSchema(true)
                .decode(
                    Map.of(
                        "action", "version_detail", "documentId", "d", "revision", Long.MAX_VALUE)))
        .containsEntry("revision", Long.MAX_VALUE);

    // 校验须发生在分派前，不允许字段串用到其他动作。
    assertThatThrownBy(
            () ->
                captureTool
                    .inputSchema(false)
                    .decode(Map.of("action", "trash", "captureId", "c", "title", "ignored")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                docTool.inputSchema(false).decode(Map.of("action", "set_tags", "documentId", "d")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                workspaceTool
                    .inputSchema(false)
                    .decode(Map.of("action", "skill_save", "theme", "light")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(
            docTool
                .inputSchema(false)
                .decode(Map.of("action", "set_tags", "documentId", "d", "tagIds", List.of())))
        .containsEntry("tagIds", List.of());

    // Security red lines: permanent deletes, auth/sessions, API keys, approval-mode toggling
    // rejected
    assertThatThrownBy(
            () -> captureTool.inputSchema(false).decode(Map.of("action", "permanent_delete")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> docTool.inputSchema(false).decode(Map.of("action", "empty_trash")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> docTool.inputSchema(false).decode(Map.of("action", "delete_tag")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> workspaceTool.inputSchema(false).decode(Map.of("action", "set_approval_mode")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> workspaceTool.inputSchema(false).decode(Map.of("action", "change_password")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> workspaceTool.inputSchema(false).decode(Map.of("action", "list_api_keys")))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
