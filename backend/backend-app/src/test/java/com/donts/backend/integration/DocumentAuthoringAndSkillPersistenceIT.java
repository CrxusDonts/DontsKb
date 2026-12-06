package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** 在真实 PostgreSQL 17 V1 基线上验证 Harness v3 文档直写/挂起审批与 activated_skills 持久化。 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class DocumentAuthoringAndSkillPersistenceIT {
  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ModelProviders modelProviders;
  @Autowired ModelProfiles modelProfiles;
  @Autowired ConversationStore conversations;
  @Autowired TaskStore tasks;
  @Autowired ApprovalService approvals;
  @Autowired KnowledgeApi knowledge;
  @Autowired DocumentAuthoringTools authoringTools;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void writeDocAndEditDocBypassCommitAtomicallyAndRejectAmbiguousOrStaleEdits() {
    String owner = createOwner("bypass-doc");
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    RunLease lease = startTask(owner, session, "Bypass 直写测试");

    var toolkit = authoringTools.toolkit(lease, () -> true, ApprovalMode.BYPASS, null, null);
    var writeInput =
        Map.<String, Object>of("title", "Harness v3 直写文章", "markdown", "第一段唯一原文\n\n重复段落\n\n重复段落");
    ToolResultBlock writeResult =
        toolkit
            .getTool(AgentToolNames.WRITE_DOC)
            .callAsync(param("bypass-write-1", AgentToolNames.WRITE_DOC, writeInput))
            .block(Duration.ofSeconds(10));
    assertThat(writeResult).isNotNull();
    assertThat(writeResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<?, ?> writePayload = JsonUtils.fromJson(text(writeResult), Map.class);
    assertThat(writePayload.get("status")).isEqualTo("applied");
    String documentId = String.valueOf(writePayload.get("documentId"));
    assertThat(((Number) writePayload.get("revision")).longValue()).isEqualTo(1L);

    var created = knowledge.readSnapshot(owner, documentId);
    assertThat(created.title()).isEqualTo("Harness v3 直写文章");
    assertThat(created.revision()).isEqualTo(1L);
    List<String> originalBlockIds =
        created.content().editor().children().stream().map(node -> node.blockId()).toList();
    assertThat(originalBlockIds).hasSize(3);

    Map<String, Object> proposalRow =
        jdbc.queryForMap(
            "SELECT status, auto_approved, receipt IS NOT NULL AS has_receipt FROM agent_proposals WHERE task_id = ? AND call_id = ?",
            lease.taskId(),
            "bypass-write-1");
    assertThat(proposalRow.get("status")).isEqualTo("applied");
    assertThat(proposalRow.get("auto_approved")).isEqualTo(Boolean.TRUE);
    assertThat(proposalRow.get("has_receipt")).isEqualTo(Boolean.TRUE);

    // 歧义 replace_text 必须确定性拒绝且零写入。
    var ambiguousInput =
        Map.<String, Object>of(
            "documentId",
            documentId,
            "baseRevision",
            1,
            "operations",
            List.of(Map.of("type", "replace_text", "oldText", "重复段落", "newText", "已替换")));
    ToolResultBlock ambiguousResult =
        toolkit
            .getTool(AgentToolNames.EDIT_DOC)
            .callAsync(param("bypass-edit-ambiguous", AgentToolNames.EDIT_DOC, ambiguousInput))
            .block(Duration.ofSeconds(10));
    assertThat(ambiguousResult).isNotNull();
    assertThat(ambiguousResult.getState()).isEqualTo(ToolResultState.ERROR);
    Map<?, ?> ambiguousPayload = JsonUtils.fromJson(text(ambiguousResult), Map.class);
    assertThat(ambiguousPayload.get("code")).isEqualTo("ambiguous_match");
    assertThat(knowledge.readSnapshot(owner, documentId).revision()).isEqualTo(1L);

    // 唯一匹配 replace_text 在 Bypass 下单事务提交，保留未改块 ID。
    var editInput =
        Map.<String, Object>of(
            "documentId",
            documentId,
            "baseRevision",
            1,
            "title",
            "Harness v3 已更新",
            "operations",
            List.of(Map.of("type", "replace_text", "oldText", "第一段唯一原文", "newText", "第一段定稿")));
    ToolResultBlock editResult =
        toolkit
            .getTool(AgentToolNames.EDIT_DOC)
            .callAsync(param("bypass-edit-1", AgentToolNames.EDIT_DOC, editInput))
            .block(Duration.ofSeconds(10));
    assertThat(editResult).isNotNull();
    assertThat(editResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    Map<?, ?> editPayload = JsonUtils.fromJson(text(editResult), Map.class);
    assertThat(editPayload.get("status")).isEqualTo("applied");
    assertThat(((Number) editPayload.get("revision")).longValue()).isEqualTo(2L);

    var updated = knowledge.readSnapshot(owner, documentId);
    assertThat(updated.title()).isEqualTo("Harness v3 已更新");
    assertThat(updated.revision()).isEqualTo(2L);
    assertThat(updated.content().editor().children().get(1).blockId())
        .isEqualTo(originalBlockIds.get(1));
    assertThat(updated.content().editor().children().get(2).blockId())
        .isEqualTo(originalBlockIds.get(2));

    // 过期 baseRevision 返回 revision_conflict + currentRevision 且零写入。
    var staleInput =
        Map.<String, Object>of(
            "documentId",
            documentId,
            "baseRevision",
            1,
            "operations",
            List.of(Map.of("type", "replace_text", "oldText", "第一段定稿", "newText", "不应覆盖")));
    ToolResultBlock staleResult =
        toolkit
            .getTool(AgentToolNames.EDIT_DOC)
            .callAsync(param("bypass-edit-stale", AgentToolNames.EDIT_DOC, staleInput))
            .block(Duration.ofSeconds(10));
    assertThat(staleResult).isNotNull();
    assertThat(staleResult.getState()).isEqualTo(ToolResultState.ERROR);
    Map<?, ?> stalePayload = JsonUtils.fromJson(text(staleResult), Map.class);
    assertThat(stalePayload.get("code")).isEqualTo("revision_conflict");
    assertThat(((Number) stalePayload.get("currentRevision")).longValue()).isEqualTo(2L);
    assertThat(knowledge.readSnapshot(owner, documentId).revision()).isEqualTo(2L);

    tasks.cancel(owner, lease.taskId());
  }

  @Test
  void writeDocAndEditDocDefaultModeFreezeProposalSuspendAndApplyAfterConfirm() {
    String owner = createOwner("default-doc");
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    RunLease lease = startTask(owner, session, "Default 审批挂起测试");

    var toolkit = authoringTools.toolkit(lease, () -> true, ApprovalMode.DEFAULT, null, null);
    var writeInput = Map.<String, Object>of("title", "待审批文章", "markdown", "初始待审段落");
    var writeCall =
        toolkit
            .getTool(AgentToolNames.WRITE_DOC)
            .callAsync(param("default-write-1", AgentToolNames.WRITE_DOC, writeInput));
    assertThatThrownBy(() -> writeCall.block(Duration.ofSeconds(10)))
        .isInstanceOf(ToolSuspendException.class)
        .hasMessageContaining(DocumentAuthoringTools.SUSPEND_REASON);

    // 挂起期间严禁提前落盘至正式知识库。
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_documents WHERE owner_id = ?",
                Integer.class,
                owner))
        .isZero();
    String createProposalId =
        jdbc.queryForObject(
            "SELECT id FROM agent_proposals WHERE task_id = ? AND call_id = ?",
            String.class,
            lease.taskId(),
            "default-write-1");
    var createProposal = approvals.inspect(owner, createProposalId);
    assertThat(createProposal.status()).isEqualTo("pending");
    assertThat(createProposal.autoApproved()).isFalse();

    tasks.finish(lease, null, "approval_required");
    var createConfirmed =
        approvals.confirm(
            session, createProposal.id(), UUID.randomUUID().toString(), createProposal.digest());
    assertThat(createConfirmed.status()).isEqualTo("applied");
    String documentId = createConfirmed.receipt().targetId();
    assertThat(knowledge.readSnapshot(owner, documentId).title()).isEqualTo("待审批文章");

    // 审批恢复后继续 edit_doc 同样单跳挂起，确认后推进至 r2。
    RunLease resumed = tasks.claim().orElseThrow();
    var resumedToolkit =
        authoringTools.toolkit(resumed, () -> true, ApprovalMode.DEFAULT, null, null);
    var editInput =
        Map.<String, Object>of(
            "documentId",
            documentId,
            "baseRevision",
            1,
            "operations",
            List.of(Map.of("type", "replace_text", "oldText", "初始待审段落", "newText", "审批后正式正文")));
    var editCall =
        resumedToolkit
            .getTool(AgentToolNames.EDIT_DOC)
            .callAsync(param("default-edit-1", AgentToolNames.EDIT_DOC, editInput));
    assertThatThrownBy(() -> editCall.block(Duration.ofSeconds(10)))
        .isInstanceOf(ToolSuspendException.class)
        .hasMessageContaining(DocumentAuthoringTools.SUSPEND_REASON);
    assertThat(knowledge.readSnapshot(owner, documentId).revision()).isEqualTo(1L);

    String editProposalId =
        jdbc.queryForObject(
            "SELECT id FROM agent_proposals WHERE task_id = ? AND call_id = ?",
            String.class,
            resumed.taskId(),
            "default-edit-1");
    var editProposal = approvals.inspect(owner, editProposalId);
    tasks.finish(resumed, null, "approval_required");
    var editConfirmed =
        approvals.confirm(
            session, editProposal.id(), UUID.randomUUID().toString(), editProposal.digest());
    assertThat(editConfirmed.status()).isEqualTo("applied");
    assertThat(editConfirmed.receipt().revision()).isEqualTo(2L);
    assertThat(knowledge.readSnapshot(owner, documentId).revision()).isEqualTo(2L);

    tasks.cancel(owner, resumed.taskId());
  }

  @Test
  void activatedSkillsPersistIdempotentlyInJsonbAndRestoreAcrossTaskResume() {
    String owner = createOwner("skills-persist");
    SessionReference session = AgentPersistenceAcceptanceIT.activeSession(owner);
    RunLease lease = startTask(owner, session, "持久化已激活技能");

    assertThat(tasks.loadRunInput(lease).activatedSkills()).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT activated_skills::text FROM agent_tasks WHERE id = ?",
                String.class,
                lease.taskId()))
        .isEqualTo("[]");

    tasks.recordActivatedSkill(lease, "diagram-design");
    tasks.recordActivatedSkill(lease, "diagram-design");
    tasks.recordActivatedSkill(lease, "technical-writing");
    tasks.recordActivatedSkill(lease, "   ");
    tasks.recordActivatedSkill(lease.toBuilder().ownerId("other-owner").build(), "foreign-skill");

    assertThat(tasks.loadRunInput(lease).activatedSkills())
        .containsExactlyInAnyOrder("diagram-design", "technical-writing");
    Integer jsonbLength =
        jdbc.queryForObject(
            "SELECT jsonb_array_length(activated_skills) FROM agent_tasks WHERE id = ?",
            Integer.class,
            lease.taskId());
    assertThat(jsonbLength).isEqualTo(2);

    tasks.finish(lease, null, "execution_interrupted");
    tasks.resume(session, lease.taskId(), UUID.randomUUID().toString(), lease.goalRevision());
    RunLease resumed = tasks.claim().orElseThrow();
    assertThat(tasks.loadRunInput(resumed).activatedSkills())
        .containsExactlyInAnyOrder("diagram-design", "technical-writing");

    tasks.cancel(owner, resumed.taskId());
  }

  private String createOwner(String prefix) {
    String owner =
        identity
            .initialize(
                prefix + "-" + UUID.randomUUID().toString().substring(0, 10),
                "isolated-harness-v3-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    return owner;
  }

  private RunLease startTask(String owner, SessionReference session, String goal) {
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(UUID.randomUUID().toString())
            .goal(goal)
            .executionInputs(ExecutionInputs.empty())
            .build());
    return tasks.claim().orElseThrow();
  }

  private static ToolCallParam param(String id, String name, Map<String, Object> input) {
    return ToolCallParam.builder()
        .toolUseBlock(
            ToolUseBlock.builder()
                .id(id)
                .name(name)
                .input(input)
                .content(JsonUtils.toJson(input))
                .build())
        .input(input)
        .build();
  }

  private static String text(ToolResultBlock result) {
    return result.getOutput().stream()
        .map(block -> ((TextBlock) block).getText())
        .collect(java.util.stream.Collectors.joining());
  }
}
