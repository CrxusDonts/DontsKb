package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateMode;
import com.donts.backend.agent.application.conversation.ConversationWorkingSet;
import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskAdmissionQuery;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.trace.ToolExecutionTrace;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.State;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** 仅由 test_agent.py 用本次专用 TEST_DATABASE_URL 启动；缺少环境必须失败。 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentPersistenceAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired DelegatedTaskStore delegation;
  @Autowired com.donts.backend.agent.application.material.ExecutionResults executionResults;
  @Autowired PersonalMemoryStore memories;
  @Autowired ConversationStore conversations;
  @Autowired ConversationCompactionStore conversationCompactions;
  @Autowired ConversationWorkingSet conversationWorkingSet;
  @Autowired ConversationEvents events;
  @Autowired TaskFence fence;
  @Autowired TaskBudgetStore budgets;
  @Autowired TaskStreamStore streams;
  @Autowired ExecutionHistoryStore history;
  @Autowired TaskMaterialStore taskMaterials;
  @Autowired ModelReferences modelReferences;
  @Autowired TaskDelivery taskDelivery;
  @Autowired WorkspaceOutputStore workspaceOutputs;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired AgentStateStore framework;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;

  @Autowired
  com.donts.backend.agent.application.conversation.ConversationDocumentReads documentReads;

  @Autowired com.donts.backend.agent.application.conversation.ConversationWorkingSet workingSets;
  @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
  @Autowired com.donts.backend.knowledge.api.KnowledgeApi knowledge;
  @Autowired com.donts.backend.agent.application.material.KnowledgeMaterials materials;
  @Autowired com.donts.backend.knowledge.api.KnowledgeEditApi edits;
  @Autowired com.donts.backend.agent.application.approval.ApprovalService approvals;
  @Autowired com.donts.backend.agent.application.content.DocumentCandidates documentCandidates;

  @Autowired com.donts.backend.agent.application.content.port.DocumentCandidateStore candidateStore;

  @Autowired
  com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore artifactStore;

  String owner;
  SessionReference session;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+"))
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
    return value;
  }

  @BeforeEach
  void account() {
    owner =
        identity
            .initialize(
                "agent-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    session = activeSession(owner);
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
  }

  String conversation() {
    return conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
  }

  void finishAssessed(RunLease lease, String answer) {
    DeliveryAssessment assessment =
        taskDelivery.assess(
            tasks.loadRunInput(lease), new EngineRunResult.Completed(answer, List.of()));
    tasks.finish(lease, assessment, null);
  }

  @Test
  void delegationAdmissionIsAtomicAndReplaysSameAssignmentsInCallerOrder() {
    String conversation = conversation();
    var parent = submit(conversation, UUID.randomUUID().toString(), "核对");
    RunLease lease = tasks.claim().orElseThrow();
    var first = new DelegatedAssignment("先核对资料", "工作上下文不出现在父任务");
    var second = new DelegatedAssignment("再归纳差异", "独立方式");
    var started = delegation.start(lease, "batch-1", List.of(first, second));
    assertThat(started.started()).isTrue();
    assertThat(started.tasks()).extracting("goal").containsExactly(first.goal(), second.goal());
    AgentEventView startedEvent = conversations.events(owner, conversation, 0).getLast();
    String startedJson = com.donts.backend.common.json.JsonUtils.toJson(startedEvent.payload());
    assertThat(startedEvent.kind()).isEqualTo("task");
    assertThat(startedJson)
        .contains("\"delegatedTasks\"", "\"summary\":null")
        .doesNotContain(first.context());
    assertThat(delegation.start(lease, "batch-1", List.of(first, second)).started()).isFalse();
    assertThatThrownBy(() -> delegation.start(lease, "batch-1", List.of(second, first)))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                delegation.start(
                    lease,
                    "too-many-in-one-call",
                    List.of(
                        new DelegatedAssignment("第三份", ""),
                        new DelegatedAssignment("第四份", ""),
                        new DelegatedAssignment("第五份", ""),
                        new DelegatedAssignment("第六份", ""))))
        .isInstanceOf(BusinessException.class);
    String firstId = started.tasks().getFirst().id();
    delegation.finish(lease, firstId, "succeeded", "核对完成");
    delegation.finish(lease, started.tasks().getLast().id(), "failed", null);
    var retry = delegation.start(lease, "different-model-call", List.of(second, first));
    assertThat(retry.started()).isTrue();
    assertThat(retry.tasks()).extracting("status").containsExactly("running", "succeeded");
    assertThat(retry.tasks().getLast().id()).isEqualTo(firstId);
    assertThat(retry.tasks().getFirst().id()).isNotEqualTo(started.tasks().getLast().id());
    assertThat(tasks.findView(owner, parent.id()).orElseThrow().delegatedTasks())
        .extracting("status")
        .containsExactly("succeeded", "failed", "running");
    assertThat(
            conversations
                .events(owner, conversation, 0)
                .getLast()
                .payload()
                .task()
                .delegatedTasks())
        .isEqualTo(tasks.findView(owner, parent.id()).orElseThrow().delegatedTasks());
    finishAssessed(lease, "任务汇总");
  }

  @Test
  void delegationRecoveryRetainsFinishedWorkAndRejectsLateChildCallbacks() {
    var parent = submit(conversation(), UUID.randomUUID().toString(), "阅读报告");
    RunLease before = tasks.claim().orElseThrow();
    var assignments =
        List.of(new DelegatedAssignment("读第一份", "上下文 A"), new DelegatedAssignment("读第二份", "上下文 B"));
    var initial = delegation.start(before, "batch", assignments);
    String ready = initial.tasks().getFirst().id();
    String unfinished = initial.tasks().getLast().id();
    delegation.finish(before, ready, "succeeded", "第一份摘要");
    jdbc.update(
        "UPDATE agent_runs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",
        before.runId());
    tasks.recoverExpired();
    assertThat(tasks.findView(owner, parent.id()).orElseThrow().delegatedTasks())
        .extracting("status")
        .containsExactly("succeeded", "cancelled");
    assertThat(
            tasks.findView(owner, parent.id()).orElseThrow().delegatedTasks().getLast().errorCode())
        .isEqualTo("parent_cancelled");
    assertThatThrownBy(() -> delegation.finish(before, unfinished, "succeeded", "迟到"))
        .isInstanceOf(BusinessException.class);

    tasks.resume(session, parent.id(), UUID.randomUUID().toString(), parent.goalRevision());
    RunLease after = tasks.claim().orElseThrow();
    var replay = delegation.start(after, "resumed-provider-call", assignments);
    assertThat(replay.started()).isTrue();
    assertThat(replay.tasks().getFirst().id()).isEqualTo(ready);
    assertThat(replay.tasks().getFirst().summary()).isEqualTo("第一份摘要");
    assertThat(replay.tasks().getLast().status()).isEqualTo("running");
    assertThat(replay.tasks().getLast().id()).isNotEqualTo(unfinished);
    finishAssessed(after, "父任务完成");
  }

  @Test
  void delegationProjectionAndQuotaResetPerGoalRevisionUpToNine() {
    var parent = submit(conversation(), UUID.randomUUID().toString(), "原任务");
    RunLease previous = tasks.claim().orElseThrow();
    delegation.start(
        previous,
        "old-batch",
        List.of(new DelegatedAssignment("旧调研 A", ""), new DelegatedAssignment("旧调研 B", "")));
    var updated =
        tasks.steer(session, parent.id(), UUID.randomUUID().toString(), 1, "新目标", List.of());
    assertThat(updated.goalRevision()).isEqualTo(2);
    assertThat(updated.delegatedTasks()).isEmpty();
    assertThatThrownBy(
            () ->
                delegation.start(
                    previous, "late", List.of(new DelegatedAssignment("不允许继续旧目标", ""))))
        .isInstanceOf(BusinessException.class);
    finishAssessed(previous, "旧任务收尾");

    RunLease current = tasks.claim().orElseThrow();
    for (int batch = 0; batch < 3; batch++) {
      int base = batch * 3;
      var started =
          delegation.start(
              current,
              "rev2-batch-" + batch,
              List.of(
                  new DelegatedAssignment("新调研 " + (base + 1), ""),
                  new DelegatedAssignment("新调研 " + (base + 2), ""),
                  new DelegatedAssignment("新调研 " + (base + 3), "")));
      assertThat(started.started()).isTrue();
    }
    assertThatThrownBy(
            () ->
                delegation.start(
                    current, "rev2-overflow", List.of(new DelegatedAssignment("第十项", ""))))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.findView(owner, parent.id()).orElseThrow().delegatedTasks()).hasSize(9);
    finishAssessed(current, "新任务汇总");
  }

  @Test
  void delegationDetailStepsMaterialsFullOutputAndSingleCancelPersistAtomically() {
    var parent = submit(conversation(), UUID.randomUUID().toString(), "深度调研");
    RunLease lease = tasks.claim().orElseThrow();
    var started =
        delegation.start(
            lease,
            "obs-batch",
            List.of(
                new DelegatedAssignment("核对超长报告", "原始背景材料", "知识调研"),
                new DelegatedAssignment("持续等待取消", "背景 B", "内容审阅")));
    String childOne = started.tasks().getFirst().id();
    String childTwo = started.tasks().getLast().id();

    delegation.recordIteration(lease, childOne, 1, "第 1 轮思考");
    delegation.recordThinkingStep(lease, childOne, "第 1 轮思考", "先查材料", "完整思考内容", 40L);
    var step =
        delegation.recordStepStart(
            lease, childOne, "tool_call", "读取知识材料", "设计稿", "{\"q\":\"设计\"}", "读取知识材料：设计稿");
    String materialId = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO agent_task_materials(id,task_id,owner_id,external_source,title,revision,sha256,characters,read_characters,byte_size,body) "
            + "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        materialId,
        parent.id(),
        owner,
        "delegated:test:" + materialId,
        "子任务关联材料",
        2L,
        "a".repeat(64),
        880,
        880,
        880,
        "材料正文");
    delegation.finishStep(
        lease, childOne, step.id(), "completed", null, "已读取 880 字", materialId, 120L, "整理结论");

    String longOutput = "详尽分析正文".repeat(900);
    String ref = executionResults.store(lease, "delegated:" + childOne, longOutput);
    delegation.finish(
        lease,
        childOne,
        com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome.builder()
            .status("succeeded")
            .summary(longOutput.substring(0, 4000))
            .truncated(true)
            .fullResultRef(ref)
            .fullResultChars(longOutput.length())
            .durationMs(520L)
            .build());

    // 单独取消第二个运行中子任务，不影响第一个已成功子任务与父任务。
    var cancelled = delegation.cancel(owner, parent.id(), childTwo);
    assertThat(cancelled.status()).isEqualTo("cancelled");
    assertThat(cancelled.errorCode()).isEqualTo("cancelled_by_user");
    assertThat(delegation.cancel(owner, parent.id(), childTwo)).isEqualTo(cancelled);
    assertThatThrownBy(() -> delegation.detail("other-owner", parent.id(), childOne, 0))
        .isInstanceOf(BusinessException.class);

    // 即使父任务已完成（无活跃租约），按需详情接口仍可完整回读 64KiB 内超长正文与材料。
    finishAssessed(lease, "汇总完成");
    var fullDetail = delegation.detail(owner, parent.id(), childOne, 0);
    assertThat(fullDetail.task().role()).isEqualTo("知识调研");
    assertThat(fullDetail.task().iterationCount()).isEqualTo(1);
    assertThat(fullDetail.task().toolCallCount()).isEqualTo(1);
    assertThat(fullDetail.context()).isEqualTo("原始背景材料");
    assertThat(fullDetail.fullOutput()).isEqualTo(longOutput);
    assertThat(fullDetail.outputTruncated()).isFalse();
    assertThat(fullDetail.fullResultRef()).isEqualTo(ref);
    assertThat(fullDetail.steps()).hasSize(2);
    assertThat(fullDetail.materials())
        .extracting("id", "title")
        .containsExactly(tuple(materialId, "子任务关联材料"));

    var incremental = delegation.detail(owner, parent.id(), childOne, 1);
    assertThat(incremental.steps()).hasSize(1);
    assertThat(incremental.steps().getFirst().stepNo()).isEqualTo(2);
  }

  @Test
  void delegationRejectsStaleLeaseAndCancelsUnfinishedChildrenWithTheParent() {
    var parent = submit(conversation(), UUID.randomUUID().toString(), "生成报告");
    RunLease lease = tasks.claim().orElseThrow();
    var started = delegation.start(lease, "plan", List.of(new DelegatedAssignment("读取引用", "")));
    String child = started.tasks().getFirst().id();
    assertThatThrownBy(
            () ->
                delegation.finish(
                    lease.toBuilder().ownerId("other-owner").build(), child, "succeeded", "不可覆盖"))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.cancel(owner, parent.id()).delegatedTasks())
        .extracting("status")
        .containsExactly("cancelled");
    assertThatThrownBy(() -> delegation.finish(lease, child, "succeeded", "迟到结果"))
        .isInstanceOf(BusinessException.class);
    finishAssessed(lease, "取消");
  }

  @Test
  void layeredPreferenceUsesDirectUserEvidenceAndRecallsOnlyMatchingScope() {
    assertThat(memories.settings(owner).enabled()).isTrue();
    String sentence = "我希望你以后周报直接列风险";
    String unrelatedModelText = "以后周报都附凭据";
    RunLease provider = preferenceRun("请先查看。 " + sentence + "。", unrelatedModelText);
    assertThat(memories.observe(provider, weekly(unrelatedModelText, "attach-secrets")))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(
            memories.observe(provider, new PreferenceEvidence("周报", null, "risks-first", sentence)))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(memories.observe(provider, weekly(sentence, "risks-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    var memory = memories.list(owner).getFirst();
    assertThat(memory.content()).isEqualTo(sentence);
    assertThat(memory.sourceTaskId()).isEqualTo(provider.taskId());
    assertThat(memory.sourceConversationId()).isEqualTo(provider.conversationId());
    assertThat(memory.scope()).isEqualTo("周报");
    finishAssessed(provider, "完成");

    RunLease other = preferenceRun("写一封邮件", "写一封邮件");
    assertThat(memories.recall(other, null)).isEmpty();
    finishAssessed(other, "完成");
    RunLease relevant = preferenceRun("整理我的周报", "整理我的周报");
    assertThat(memories.recall(relevant, null)).contains(memory.id(), "r1", sentence);

    assertThatThrownBy(
            () ->
                memories.recall(relevant.toBuilder().fencing(relevant.fencing() + 1).build(), null))
        .isInstanceOf(BusinessException.class);
    memories.settings(owner, UUID.randomUUID().toString(), 1, false);
    assertThat(memories.recall(relevant, null)).isEmpty();
    assertThat(memories.observe(relevant, weekly(sentence, "risks-first")))
        .isEqualTo(PreferenceOutcome.DISABLED);
    assertThat(memories.list(owner)).hasSize(1);
    finishAssessed(relevant, "完成");
  }

  @Test
  void layeredPreferencePromotesTwoIndependentAssertionsAndPreventsOldEvidenceResurrection() {
    String firstText = "周报先列风险";
    String secondText = "我平时写周报会把风险排第一";
    RunLease first = preferenceRun(firstText, firstText);
    assertThat(memories.observe(first, weekly(firstText, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    assertThat(memories.observe(first, weekly(firstText, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    assertThat(memories.list(owner)).isEmpty();
    finishAssessed(first, "完成");

    RunLease second = preferenceRun(secondText, secondText);
    assertThat(memories.observe(second, weekly(secondText, "risks-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(memories.observe(second, weekly(secondText, "risks-first")))
        .isEqualTo(PreferenceOutcome.UNCHANGED);
    var saved = memories.list(owner).getFirst();
    finishAssessed(second, "完成");

    String oldText = "以后我的周报不要写风险";
    RunLease waiting = preferenceRun(oldText, oldText);
    String correction = "把我的周报偏好改为先列进展";
    RunLease newRun = preferenceRun(correction, correction);
    assertThat(
            memories.correct(
                newRun, saved.id(), saved.revision(), weekly(correction, "progress-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(
            memories.correct(
                newRun, saved.id(), saved.revision(), weekly(correction, "progress-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(memories.list(owner).getFirst().content()).isEqualTo(correction);
    assertThat(memories.list(owner).getFirst().sourceTaskId()).isEqualTo(newRun.taskId());
    assertThat(memories.correct(waiting, saved.id(), 2, weekly(oldText, "no-risks")))
        .isEqualTo(PreferenceOutcome.REJECTED);
    finishAssessed(newRun, "完成");

    String withdrawal = "忘记我的周报偏好";
    RunLease withdrawing = preferenceRun(withdrawal, withdrawal);
    assertThat(memories.forget(withdrawing, saved.id(), 2, withdrawal))
        .isEqualTo(PreferenceOutcome.FORGOTTEN);
    assertThat(memories.forget(withdrawing, saved.id(), 2, withdrawal))
        .isEqualTo(PreferenceOutcome.FORGOTTEN);
    assertThat(memories.observe(waiting, weekly(oldText, "no-risks")))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(memories.observe(waiting, new PreferenceEvidence("风险", "周报", "no-risks", oldText)))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(memories.list(owner)).isEmpty();
    finishAssessed(withdrawing, "完成");
    finishAssessed(waiting, "完成");
  }

  @Test
  void layeredMemoryClearFencesOldMessagesAndPendingObservations() {
    String firstText = "我的周报通常先列风险";
    RunLease first = preferenceRun(firstText, firstText);
    assertThat(memories.observe(first, weekly(firstText, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    memories.clear(owner, UUID.randomUUID().toString());
    assertThat(memories.observe(first, weekly(firstText, "risks-first")))
        .isEqualTo(PreferenceOutcome.REJECTED);
    finishAssessed(first, "完成");
    String laterText = "我平时写周报会把风险排第一";
    RunLease later = preferenceRun(laterText, laterText);
    assertThat(memories.observe(later, weekly(laterText, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    assertThat(memories.list(owner)).isEmpty();
    finishAssessed(later, "完成");
  }

  @Test
  void layeredPreferenceWillNotMutateASecondScopeMentionedAsComparison() {
    String weekly = "以后我的周报直接列风险";
    String monthly = "以后我的月报先写结论";
    RunLease week = preferenceRun(weekly, weekly);
    assertThat(memories.observe(week, weekly(weekly, "risks-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    finishAssessed(week, "完成");
    RunLease month = preferenceRun(monthly, monthly);
    var monthEvidence = new PreferenceEvidence("月报", "月报", "conclusion-first", monthly);
    assertThat(memories.observe(month, monthEvidence)).isEqualTo(PreferenceOutcome.SAVED);
    finishAssessed(month, "完成");
    var monthlyMemory =
        memories.list(owner).stream()
            .filter(memory -> memory.scope().equals("月报"))
            .findFirst()
            .orElseThrow();
    var weeklyMemory =
        memories.list(owner).stream()
            .filter(memory -> memory.scope().equals("周报"))
            .findFirst()
            .orElseThrow();

    String compare = "把我的周报偏好改成和月报一样";
    RunLease update = preferenceRun(compare, compare);
    assertThat(
            memories.correct(
                update,
                monthlyMemory.id(),
                monthlyMemory.revision(),
                new PreferenceEvidence("月报", "月报", "same", compare)))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(
            memories.correct(
                update, weeklyMemory.id(), weeklyMemory.revision(), weekly(compare, "same")))
        .isEqualTo(PreferenceOutcome.SAVED);
    finishAssessed(update, "完成");

    String newOrdering = "以后，周报先列进展";
    RunLease later = preferenceRun(newOrdering, newOrdering);
    assertThat(
            memories.correct(
                later,
                weeklyMemory.id(),
                weeklyMemory.revision() + 1,
                weekly(newOrdering, "progress-first")))
        .isEqualTo(PreferenceOutcome.SAVED);
    finishAssessed(later, "完成");
    assertThat(memories.list(owner))
        .anySatisfy(
            memory -> {
              assertThat(memory.id()).isEqualTo(monthlyMemory.id());
              assertThat(memory.content()).isEqualTo(monthly);
              assertThat(memory.revision()).isEqualTo(1);
            });
  }

  @Test
  void layeredPreferenceKeepsStandingNegativeRequestAndDiscardsOneOffAndRefusal() {
    String local = "这次别让我手填";
    String refused = "以后不要记录我的位置";
    String instruction = "别再让我手动填记忆了";
    RunLease run = preferenceRun(local + "。" + refused + "。" + instruction + "。", instruction);
    assertThat(memories.observe(run, new PreferenceEvidence("手填", null, "manual-entry", local)))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(memories.observe(run, new PreferenceEvidence("位置", null, "location", refused)))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(
            memories.observe(
                run, new PreferenceEvidence("手动填记忆", null, "no-manual-entry", instruction)))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(memories.list(owner)).singleElement().extracting("content").isEqualTo(instruction);
    finishAssessed(run, "完成");
  }

  @Test
  void layeredPreferenceSerializesSimultaneousObservationsForOneTopic() throws Exception {
    String first = "我以后希望周报先列风险";
    String second = "我以后希望周报先列进展";
    RunLease firstLease = preferenceRun(first, first);
    RunLease secondLease = preferenceRun(second, second);
    CompletableFuture<PreferenceOutcome> one =
        CompletableFuture.supplyAsync(() -> memories.observe(firstLease, weekly(first, "risks")));
    CompletableFuture<PreferenceOutcome> two =
        CompletableFuture.supplyAsync(
            () -> memories.observe(secondLease, weekly(second, "progress")));
    assertThat(List.of(one.get(10, TimeUnit.SECONDS), two.get(10, TimeUnit.SECONDS)))
        .containsExactlyInAnyOrder(PreferenceOutcome.SAVED, PreferenceOutcome.UNCHANGED);
    assertThat(memories.list(owner)).hasSize(1);
    finishAssessed(firstLease, "完成");
    finishAssessed(secondLease, "完成");
  }

  @Test
  void layeredPreferenceDoesNotMergeAnExplicitNegationIntoAnOppositeCandidate() {
    String first = "周报先列风险";
    RunLease firstLease = preferenceRun(first, first);
    assertThat(memories.observe(firstLease, weekly(first, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    finishAssessed(firstLease, "完成");

    String opposite = "我通常不要周报先列风险";
    RunLease secondLease = preferenceRun(opposite, opposite);
    assertThat(memories.observe(secondLease, weekly(opposite, "risks-first")))
        .isEqualTo(PreferenceOutcome.OBSERVED);
    assertThat(memories.list(owner)).isEmpty();
    finishAssessed(secondLease, "完成");
  }

  private RunLease preferenceRun(String userText, String taskGoal) {
    String conversation = conversation();
    String operation = UUID.randomUUID().toString();
    var command =
        ConversationMessageCommand.builder()
            .conversationId(conversation)
            .ownerId(owner)
            .operationId(operation)
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .action(ConversationMessageAction.NEW_TASK)
            .content(userText)
            .requestFingerprint("a".repeat(64))
            .build();
    var message = conversations.appendMessage(command);
    var enqueue =
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(operation)
            .goal(taskGoal)
            .triggerMessageId(message.id())
            .build();
    var task = tasks.enqueue(enqueue);
    RunLease lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    return lease;
  }

  private static PreferenceEvidence weekly(String text, String assertion) {
    return new PreferenceEvidence("周报", "周报", assertion, text);
  }

  @Test
  void abandonedArtifactDoesNotMaskLaterConfirmedBoundArtifact() {
    liveSession();
    String conversation = conversation();
    var task = submit(conversation, UUID.randomUUID().toString(), "保存完成的作品");
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    var base =
        com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(owner)
            .taskId(task.id())
            .goalRevision(lease.goalRevision())
            .version(1)
            .callId("abandoned")
            .inputHash("a".repeat(64))
            .runId(lease.runId())
            .fencing(lease.fencing())
            .kind(com.donts.backend.agent.application.content.artifact.dto.ArtifactKind.HTML)
            .state(
                com.donts.backend.agent.application.content.artifact.dto.ArtifactState.UNAVAILABLE)
            .build();
    artifactStore.save(base);
    assertThat(
            taskDelivery
                .assess(tasks.loadRunInput(lease), new EngineRunResult.Completed("说明", List.of()))
                .verdict())
        .isEqualTo(DeliveryVerdict.BLOCKED);
    var abandoned =
        base.toBuilder()
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.ABANDONED)
            .abandonReason("无法继续")
            .build();
    artifactStore.save(abandoned);
    var ready =
        base.toBuilder()
            .id(UUID.randomUUID().toString())
            .callId("ready")
            .inputHash("b".repeat(64))
            .sourceHash("c".repeat(64))
            .state(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.READY)
            .build();
    artifactStore.save(ready);
    var create =
        new com.donts.backend.agent.application.approval.dto.CreateProposalContent(
            UUID.randomUUID().toString(), "作品文章", "正式正文");
    String candidateId = UUID.randomUUID().toString();
    String digest = "d".repeat(64);
    var view =
        com.donts.backend.agent.application.content.dto.CandidateView.builder()
            .status("ready")
            .candidateId(candidateId)
            .candidateVersion(1)
            .digest(digest)
            .issues(java.util.List.of())
            .warnings(java.util.List.of())
            .build();
    var payload =
        new com.donts.backend.agent.application.content.dto.CandidatePayload(
            create.content(), create, null, java.util.List.of(ready));
    candidateStore.save(
        com.donts.backend.agent.application.content.dto.DocumentCandidate.builder()
            .id(candidateId)
            .ownerId(owner)
            .taskId(task.id())
            .goalRevision(lease.goalRevision())
            .targetKey("new")
            .version(1)
            .state(com.donts.backend.agent.application.content.dto.CandidateState.READY)
            .inputHash("e".repeat(64))
            .payload(com.donts.backend.common.json.JsonUtils.toJson(payload))
            .view(view)
            .build());
    var proposal =
        documentCandidates.request(lease, "approve-artifact", candidateId, 1, digest).proposal();
    assertThat(proposal).isNotNull();
    assertThat(taskDelivery.assessProgress(tasks.loadRunInput(lease), null).verdict())
        .isEqualTo(DeliveryVerdict.AWAITING_DECISION);
    tasks.finish(lease, null, "approval_required");
    var receipt =
        approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(receipt.status()).isEqualTo("applied");
    assertThat(approvals.inspect(owner, proposal.id()).receipt()).isNotNull();
    var resumed = tasks.claim().orElseThrow();
    assertThat(artifactStore.find(resumed, ready.id()).orElseThrow().state())
        .isEqualTo(com.donts.backend.agent.application.content.artifact.dto.ArtifactState.BOUND);
    assertThat(
            taskDelivery
                .assess(
                    tasks.loadRunInput(resumed), new EngineRunResult.Completed("已完成保存。", List.of()))
                .verdict())
        .isEqualTo(DeliveryVerdict.COMPLETE);
  }

  TaskView submit(String conversation, String operation, String goal) {
    return tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(operation)
            .goal(goal)
            .build());
  }

  @Test
  void documentWorkflowRenewsExpiredReviewAndCompletesOnce() {
    var capture =
        captures.createNote(
            owner, UUID.randomUUID().toString(), new CaptureAgentApi.Note("会议", "周五核对记录"));
    var input =
        DocumentWorkflowInput.builder()
            .type(DocumentWorkflowInput.ORGANIZE_CAPTURE)
            .captureId(capture.id())
            .captureRevision(capture.revision())
            .build()
            .normalized();
    assertThatThrownBy(() -> materials.freezeWorkflow("outsider", input))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                materials.freezeWorkflow(
                    owner, input.toBuilder().captureRevision(capture.revision() + 1).build()))
        .isInstanceOf(BusinessException.class);
    var admission = materials.freezeWorkflow(owner, input);
    String conversation = conversation();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("整理会议")
                .contextMaterials(List.of(admission.material()))
                .executionInputs(ExecutionInputs.empty())
                .workflow(admission.source())
                .build());
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    var candidate =
        documentCandidates.prepare(
            lease,
            "draft",
            CandidateCommand.builder()
                .mode(CandidateMode.CREATE)
                .title("会议记录")
                .format("markdown")
                .body("周五核对记录。")
                .build());
    var staged = documentCandidates.stageWorkflowReview(lease, admission.source(), candidate);
    fence.fenced(
        lease, () -> documentCandidates.publishWorkflowReview(lease, admission.source(), staged));
    tasks.finish(lease, null, "approval_required");
    var waiting = conversations.snapshot(owner, conversation).tasks().getFirst();
    assertThat(waiting.status()).isEqualTo("waiting_confirmation");
    var initial = waiting.proposals().getFirst();
    assertThatThrownBy(
            () ->
                fence.fenced(
                    lease,
                    () ->
                        documentCandidates.publishWorkflowReview(
                            lease, admission.source(), staged)))
        .isInstanceOf(BusinessException.class);
    jdbc.update(
        "UPDATE agent_proposals SET expires_at=now() - interval '1 minute' WHERE id=?",
        initial.id());
    var expired =
        approvals.confirm(session, initial.id(), UUID.randomUUID().toString(), initial.digest());
    assertThat(expired.status()).isEqualTo("expired");
    assertThat(expired.receipt()).isNull();
    tasks.resume(session, task.id(), UUID.randomUUID().toString(), task.goalRevision());
    var resumed = tasks.claim().orElseThrow();
    var renewed = documentCandidates.stageWorkflowReview(resumed, admission.source(), candidate);
    fence.fenced(
        resumed,
        () -> documentCandidates.publishWorkflowReview(resumed, admission.source(), renewed));
    tasks.finish(resumed, null, "approval_required");
    assertThat(renewed.body().id()).isNotEqualTo(initial.id());
    assertThat(renewed.body().digest()).isEqualTo(initial.digest());
    var confirmed =
        approvals.confirm(
            session, renewed.body().id(), UUID.randomUUID().toString(), renewed.body().digest());
    assertThat(confirmed.status()).isEqualTo("applied");
    var complete = conversations.snapshot(owner, conversation).tasks().getFirst();
    assertThat(complete.status()).isEqualTo("completed");
    assertThat(complete.answer()).isEqualTo("文章已创建。");
    assertThat(complete.modelRequests()).isZero();
    assertThat(complete.proposals()).hasSize(2);
    assertThat(knowledge.readSnapshot(owner, confirmed.receipt().targetId()).title())
        .isEqualTo("会议记录");
  }

  @org.junit.jupiter.api.AfterEach
  void releaseOwnQueue() {
    jdbc.update(
        "UPDATE agent_runs SET status='blocked' WHERE task_id IN (SELECT id FROM agent_tasks WHERE owner_id=?) AND status='running'",
        owner);
    jdbc.update(
        "UPDATE agent_tasks SET status='cancelled' WHERE owner_id=? AND status IN ('queued','running','stopping','waiting_confirmation')",
        owner);
  }

  @Test
  void missingCurrentCapabilityDoesNotBlockLaterCurrentTaskOrConsumeLease() {
    String oldConversation = conversation();
    TaskView old = submit(oldConversation, UUID.randomUUID().toString(), "missing capability");
    jdbc.update(
        "DELETE FROM agent_task_capabilities WHERE task_id=? AND owner_id=?", old.id(), owner);
    TaskView noPolicy = submit(oldConversation, UUID.randomUUID().toString(), "missing policy");
    jdbc.update(
        "DELETE FROM agent_execution_policies WHERE task_id=? AND owner_id=?",
        noPolicy.id(),
        owner);
    TaskView invalidPolicy =
        submit(oldConversation, UUID.randomUUID().toString(), "invalid policy");
    jdbc.update(
        "UPDATE agent_execution_policies SET snapshot=jsonb_set(snapshot,'{initialOptions}','null'::jsonb) WHERE task_id=? AND owner_id=?",
        invalidPolicy.id(),
        owner);
    TaskView current = submit(oldConversation, UUID.randomUUID().toString(), "current task");
    var claimed = tasks.claim().orElseThrow();
    assertThat(claimed.taskId()).isEqualTo(current.id());
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_runs WHERE task_id=?", Integer.class, old.id()))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT status FROM agent_tasks WHERE id=?", String.class, old.id()))
        .isEqualTo("queued");
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_runs WHERE task_id=?", Integer.class, noPolicy.id()))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_runs WHERE task_id=?",
                Integer.class,
                invalidPolicy.id()))
        .isZero();
  }

  @Test
  void workingSetPersistsRealReadAndFreezesAcrossGoalResume() throws Exception {
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String digest =
        java.util.HexFormat.of()
            .formatHex(
                java.security.MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    session = new SessionReference(owner, digest);
    String conversationId = conversation();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "真实文章",
            knowledge.parseMarkdown("内容", java.util.List.of()).content(),
            null,
            null);
    submit(conversationId, UUID.randomUUID().toString(), "读取文章");
    var first = tasks.claim().orElseThrow();
    documentReads.record(first, doc.id(), doc.title(), doc.revision());
    var material = materials.read(first, doc.id(), 0);
    assertThat(material.text()).isNotBlank();
    finishAssessed(first, "读过原文");
    var secondTask = submit(conversationId, UUID.randomUUID().toString(), "精简刚才那篇");
    var second = tasks.claim().orElseThrow();
    var secondInput = tasks.loadRunInput(second);
    assertThat(secondInput.visibleRefs())
        .anySatisfy(
            entry -> {
              assertThat(entry.ref()).isInstanceOf(DocumentRef.class);
              DocumentRef docRef = (DocumentRef) entry.ref();
              assertThat(docRef.documentId()).isEqualTo(doc.id());
              assertThat(docRef.revision()).isEqualTo(doc.revision());
              assertThat(entry.title()).isEqualTo("真实文章");
              assertThat(entry.handle()).startsWith("d");
            });
    assertThat(secondInput.history().exchanges()).extracting("taskId").contains(first.taskId());
    assertThatThrownBy(() -> workingSets.freeze("outsider", conversationId))
        .isInstanceOf(BusinessException.class);
    var original = secondInput.visibleRefs();
    tasks.finish(second, null, "execution_interrupted");
    tasks.resume(session, secondTask.id(), UUID.randomUUID().toString(), 1);
    var resumed = tasks.claim().orElseThrow();
    var resumedInput = tasks.loadRunInput(resumed);
    assertThat(resumedInput.visibleRefs()).isEqualTo(original);
    assertThat(resumedInput.history()).isEqualTo(secondInput.history());
    assertThatThrownBy(() -> documentReads.record(second, doc.id(), doc.title(), doc.revision()))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void batchReplayIsIdempotentAndRejectsDifferentInputAndStaleLease() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "批次恢复");
    var lease = tasks.claim().orElseThrow();
    String batchId = UUID.randomUUID().toString();
    var batch =
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            batchId,
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "已提交")));
    long before =
        jdbc.queryForObject(
            "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, conversation);
    streams.appendDeltas(lease, batch);
    long committed =
        jdbc.queryForObject(
            "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, conversation);
    assertThat(committed).isGreaterThan(before);
    streams.appendDeltas(lease, batch);
    assertThat(
            jdbc.queryForObject(
                "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, conversation))
        .isEqualTo(committed);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_stream_batches WHERE id=?", Integer.class, batchId))
        .isOne();
    var changed =
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            batchId,
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "不同")));
    assertThatThrownBy(() -> streams.appendDeltas(lease, changed))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                streams.appendDeltas(lease.toBuilder().fencing(lease.fencing() + 1).build(), batch))
        .isInstanceOf(BusinessException.class);
    assertThat(conversations.events(owner, conversation, before))
        .filteredOn(event -> event.kind().equals("message_delta"))
        .hasSize(1)
        .first()
        .satisfies(event -> assertThat(event.payload().text()).isEqualTo("已提交"));
    assertThat(task.id()).isEqualTo(lease.taskId());
  }

  @Test
  void separateMessagesCanExceedTheOldTaskWideLimitWithoutLosingHistory() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "两个较长消息");
    var lease = tasks.claim().orElseThrow();
    long ordinal = 0;
    for (int message = 0; message < 2; message++) {
      budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
      for (int part = 0; part < 15; part++) {
        var batch =
            new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                UUID.randomUUID().toString(),
                ++ordinal,
                java.util.List.of(
                    new com.donts.backend.agent.application.task.dto.DeltaPart(
                        "text", "x".repeat(4096))));
        streams.appendDeltas(lease, batch);
      }
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT sum(octet_length(content)) FROM agent_stream_messages WHERE task_id=?",
                Long.class,
                task.id()))
        .isEqualTo(122880L);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_stream_messages WHERE task_id=? AND octet_length(content)<=65536",
                Integer.class,
                task.id()))
        .isGreaterThanOrEqualTo(2);
  }

  @Test
  void finishingSealsTheCommittedTailBeforeResult() {
    String conversation = conversation();
    submit(conversation, UUID.randomUUID().toString(), "消息收尾");
    var lease = tasks.claim().orElseThrow();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "末尾"))));
    finishAssessed(lease, "答案");
    assertThat(
            jdbc.queryForObject(
                "SELECT closed_sequence FROM agent_stream_messages WHERE task_id=?",
                Long.class,
                lease.taskId()))
        .isPositive();
    assertThat(conversations.events(owner, conversation, 0))
        .extracting(AgentEventView::kind)
        .containsSubsequence("message_delta", "message_closed", "result");
  }

  @Test
  void snapshotPagesStayAtTheirHighWaterWhileLaterMessagesArrive() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "分页恢复");
    var lease = tasks.claim().orElseThrow();
    long ordinal = 0;
    for (int message = 0; message < 10; message++) {
      budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
      streams.appendDeltas(
          lease,
          new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
              UUID.randomUUID().toString(),
              ++ordinal,
              java.util.List.of(
                  new com.donts.backend.agent.application.task.dto.DeltaPart(
                      "text", "消息" + message))));
    }
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    var snapshot = conversations.snapshot(owner, conversation);
    var first =
        snapshot.tasks().stream()
            .filter(item -> item.id().equals(task.id()))
            .findFirst()
            .orElseThrow()
            .messageHistory();
    assertThat(first.snapshotSequence()).isEqualTo(snapshot.sequence());
    assertThat(first.items()).hasSize(8);
    assertThat(first.nextCursor()).isNotBlank();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            ++ordinal,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "快照后"))));
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    var second = streams.messagePage(owner, task.id(), first.nextCursor());
    assertThat(second.snapshotSequence()).isEqualTo(first.snapshotSequence());
    assertThat(second.items()).extracting("text").containsExactly("消息8", "消息9");
    assertThat(second.nextCursor()).isNull();
    assertThatThrownBy(() -> streams.messagePage("other-owner", task.id(), first.nextCursor()))
        .isInstanceOf(BusinessException.class);
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "调整目标", List.of());
    assertThatThrownBy(() -> streams.messagePage(owner, task.id(), first.nextCursor()))
        .isInstanceOf(BusinessException.class);
    var newer =
        conversations.snapshot(owner, conversation).tasks().stream()
            .filter(item -> item.id().equals(task.id()))
            .findFirst()
            .orElseThrow()
            .messageHistory();
    var newerTail = streams.messagePage(owner, task.id(), newer.nextCursor());
    assertThat(newerTail.items()).extracting("text").containsExactly("消息8", "消息9", "快照后");
  }

  @Test
  void expiredRunRecoverySealsPreviouslyCommittedMessage() {
    String conversation = conversation();
    submit(conversation, UUID.randomUUID().toString(), "过期恢复");
    var lease = tasks.claim().orElseThrow();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "已提交内容"))));
    jdbc.update(
        "UPDATE agent_runs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",
        lease.runId());
    tasks.recoverExpired();
    assertThat(
            jdbc.queryForObject(
                "SELECT closed_sequence FROM agent_stream_messages WHERE task_id=?",
                Long.class,
                lease.taskId()))
        .isPositive();
    assertThat(conversations.events(owner, conversation, 0))
        .extracting(AgentEventView::kind)
        .containsSubsequence("message_delta", "message_closed", "task");
  }

  @Test
  void retryKeepsPriorMessageAndStartsANewCurrentDraft() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "保留旧草稿");
    var lease = tasks.claim().orElseThrow();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "前一段"))));
    streams.retryAnswer(lease);
    assertThat(
            jdbc.queryForObject(
                "SELECT content FROM agent_stream_messages WHERE task_id=? ORDER BY ordinal DESC LIMIT 1",
                String.class,
                task.id()))
        .isEqualTo("前一段");
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            2,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "新回答"))));
    var snapshot = conversations.snapshot(owner, conversation);
    var view =
        snapshot.tasks().stream()
            .filter(item -> item.id().equals(task.id()))
            .findFirst()
            .orElseThrow();
    assertThat(view.currentText()).isEqualTo("新回答");
    assertThat(view.messageHistory().items()).extracting("text").contains("前一段");
  }

  @Test
  void discardedCandidatesAreExcludedFromResumeSnapshotAndMessagePages() {
    String conversation = conversation();
    submit(conversation, UUID.randomUUID().toString(), "引用核验");
    var lease = tasks.claim().orElseThrow();
    for (int i = 0; i < 7; i++) {
      streams.delta(lease, "过程 " + i);
      streams.closeOpenStream(lease);
    }
    for (int i = 0; i < 2; i++) {
      streams.delta(lease, "缺少阅读证据的答复 " + i);
      streams.discardAnswer(lease);
      assertThat(tasks.loadRunInput(lease).previousOutput()).isEqualTo("过程 6");
    }
    streams.delta(lease, "已验证回答");
    streams.closeOpenStream(lease);
    streams.delta(lease, "后续说明");
    finishAssessed(lease, "后续说明");
    var view = conversations.snapshot(owner, conversation).tasks().getFirst();
    assertThat(view.answer()).isEqualTo("后续说明");
    assertThat(view.messageHistory().items())
        .extracting("text")
        .containsExactly("过程 0", "过程 1", "过程 2", "过程 3", "过程 4", "过程 5", "过程 6", "已验证回答");
    assertThat(
            streams.messagePage(owner, lease.taskId(), view.messageHistory().nextCursor()).items())
        .extracting("text")
        .containsExactly("后续说明");
    var events = conversations.events(owner, conversation, 0);
    var discarded =
        events.stream()
            .filter(e -> Boolean.TRUE.equals(e.payload().discarded()))
            .map(e -> e.payload().messageId())
            .toList();
    assertThat(discarded).hasSize(2).doesNotHaveDuplicates();
    assertThat(
            events.stream()
                .filter(
                    e ->
                        e.payload().messageId() != null
                            && discarded.contains(e.payload().messageId()))
                .map(AgentEventView::kind))
        .containsExactly("message_delta", "message_closed", "message_delta", "message_closed");
  }

  @Test
  void interruptedHistoryUsesTheLatestCommittedMessageRatherThanLegacyPrefix() {
    String conversation = conversation();
    submit(conversation, UUID.randomUUID().toString(), "首轮");
    var lease = tasks.claim().orElseThrow();
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    for (int part = 1; part <= 16; part++) {
      streams.appendDeltas(
          lease,
          new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
              UUID.randomUUID().toString(),
              part,
              java.util.List.of(
                  new com.donts.backend.agent.application.task.dto.DeltaPart(
                      "text", "x".repeat(4096)))));
    }
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            17,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "真实末尾"))));
    tasks.finish(lease, null, "execution_interrupted");
    submit(conversation, UUID.randomUUID().toString(), "继续");
    var next = tasks.claim().orElseThrow();
    assertThat(tasks.loadRunInput(next).history().exchanges().getLast().answer()).isEqualTo("真实末尾");
  }

  @Test
  void steeringSealsOldGoalAndCannotCarryItsOpenMessageIntoNewGoal() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "旧目标");
    var lease = tasks.claim().orElseThrow();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "旧目标已提交"))));
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "新目标", List.of());
    var steered =
        conversations.snapshot(owner, conversation).tasks().stream()
            .filter(item -> item.id().equals(task.id()))
            .findFirst()
            .orElseThrow();
    assertThat(steered.goalRevision()).isEqualTo(2);
    assertThat(steered.currentMessageId()).isNull();
    assertThat(steered.messageHistory().items()).extracting("text").contains("旧目标已提交");
    assertThatThrownBy(
            () ->
                streams.appendDeltas(
                    lease,
                    new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                        UUID.randomUUID().toString(),
                        2,
                        java.util.List.of(
                            new com.donts.backend.agent.application.task.dto.DeltaPart(
                                "text", "旧目标迟到")))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void batchOrdinalsCannotSkipOrCommitOutOfOrder() {
    String conversation = conversation();
    submit(conversation, UUID.randomUUID().toString(), "有序批次");
    var lease = tasks.claim().orElseThrow();
    var part = new com.donts.backend.agent.application.task.dto.DeltaPart("text", "片段");
    assertThatThrownBy(
            () ->
                streams.appendDeltas(
                    lease,
                    new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                        UUID.randomUUID().toString(), 2, java.util.List.of(part))))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_stream_batches WHERE run_id=?",
                Integer.class,
                lease.runId()))
        .isZero();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(), 1, java.util.List.of(part)));
    assertThatThrownBy(
            () ->
                streams.appendDeltas(
                    lease,
                    new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                        UUID.randomUUID().toString(), 3, java.util.List.of(part))))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void cancellationRejectsEveryLaterBatchWithoutNewEvents() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "取消流");
    var lease = tasks.claim().orElseThrow();
    streams.appendDeltas(
        lease,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "取消前"))));
    tasks.cancel(owner, task.id());
    long afterCancel =
        jdbc.queryForObject(
            "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, conversation);
    assertThatThrownBy(
            () ->
                streams.appendDeltas(
                    lease,
                    new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                        UUID.randomUUID().toString(),
                        2,
                        java.util.List.of(
                            new com.donts.backend.agent.application.task.dto.DeltaPart(
                                "text", "取消后")))))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, conversation))
        .isEqualTo(afterCancel);
  }

  @Test
  void newGoalWithoutOutputNeverReusesOldGoalAsItsExplanation() {
    String conversation = conversation();
    TaskView task = submit(conversation, UUID.randomUUID().toString(), "旧目标");
    var old = tasks.claim().orElseThrow();
    streams.appendDeltas(
        old,
        new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
            UUID.randomUUID().toString(),
            1,
            java.util.List.of(
                new com.donts.backend.agent.application.task.dto.DeltaPart("text", "旧目标内容"))));
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "新目标", List.of());
    tasks.finish(old, null, "execution_interrupted");
    var revised = tasks.claim().orElseThrow();
    tasks.finish(revised, null, "execution_interrupted");
    submit(conversation, UUID.randomUUID().toString(), "下一轮");
    var next = tasks.claim().orElseThrow();
    assertThat(tasks.loadRunInput(next).history().exchanges().getLast().answer()).isNull();
  }

  @Test
  void streamWritesRespectFenceAndRollbackSequenceWithDelta() {
    String c = conversation();
    TaskView task = submit(c, UUID.randomUUID().toString(), "流式事务");
    var lease = tasks.claim().orElseThrow();
    long before =
        jdbc.queryForObject("SELECT sequence FROM agent_conversations WHERE id=?", Long.class, c);
    var transaction =
        new org.springframework.transaction.support.TransactionTemplate(transactionManager);
    assertThatThrownBy(
            () ->
                transaction.executeWithoutResult(
                    status -> {
                      streams.delta(lease, "rolled-back");
                      throw new IllegalStateException("rollback");
                    }))
        .isInstanceOf(IllegalStateException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT sequence FROM agent_conversations WHERE id=?", Long.class, c))
        .isEqualTo(before);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_stream_messages WHERE task_id=? AND content LIKE '%rolled-back%'",
                Integer.class, task.id()))
        .isZero();
    assertThatThrownBy(
            () -> streams.delta(lease.toBuilder().fencing(lease.fencing() + 1).build(), "stale"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                streams.delta(
                    lease.toBuilder().goalRevision(lease.goalRevision() + 1).build(), "stale"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> streams.delta(lease.toBuilder().sessionDigest("wrong").build(), "stale"))
        .isInstanceOf(BusinessException.class);
    streams.delta(lease, "committed");
    streams.thinking(lease, "think");
    assertThat(
            jdbc.queryForObject(
                "SELECT thinking_bytes FROM agent_tasks WHERE id=?", Integer.class, task.id()))
        .isEqualTo(5);
    assertThat(conversations.events(owner, c, 0))
        .anySatisfy(
            event -> {
              assertThat(event.kind()).isEqualTo("thinking_delta");
              assertThat(event.payload().text()).isEqualTo("think");
            });
    tasks.cancel(owner, task.id());
    assertThatThrownBy(() -> streams.delta(lease, "cancelled"))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT content FROM agent_stream_messages WHERE task_id=? ORDER BY ordinal DESC LIMIT 1",
                String.class,
                task.id()))
        .isEqualTo("committed");
  }

  @Test
  void cancellationWaitsForStreamTransactionThenRejectsFurtherFragments() throws Exception {
    String c = conversation();
    TaskView task = submit(c, UUID.randomUUID().toString(), "竞争取消");
    var lease = tasks.claim().orElseThrow();
    var written = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    var transaction =
        new org.springframework.transaction.support.TransactionTemplate(transactionManager);
    var writer =
        CompletableFuture.runAsync(
            () ->
                transaction.executeWithoutResult(
                    status -> {
                      streams.delta(lease, "before-cancel");
                      written.countDown();
                      try {
                        if (!release.await(10, java.util.concurrent.TimeUnit.SECONDS))
                          throw new IllegalStateException("timeout");
                      } catch (InterruptedException error) {
                        Thread.currentThread().interrupt();
                        throw new IllegalStateException(error);
                      }
                    }));
    assertThat(written.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
    var cancelStarted = new java.util.concurrent.CountDownLatch(1);
    var cancellation =
        CompletableFuture.supplyAsync(
            () -> {
              cancelStarted.countDown();
              return tasks.cancel(owner, task.id());
            });
    assertThat(cancelStarted.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
    try {
      assertThatThrownBy(() -> cancellation.get(200, java.util.concurrent.TimeUnit.MILLISECONDS))
          .isInstanceOf(java.util.concurrent.TimeoutException.class);
    } finally {
      release.countDown();
    }
    writer.get(10, java.util.concurrent.TimeUnit.SECONDS);
    assertThat(cancellation.get(10, java.util.concurrent.TimeUnit.SECONDS).status())
        .isEqualTo("stopping");
    assertThatThrownBy(() -> streams.delta(lease, "after-cancel"))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT content FROM agent_stream_messages WHERE task_id=? ORDER BY ordinal DESC LIMIT 1",
                String.class,
                task.id()))
        .isEqualTo("before-cancel");
  }

  @Test
  void approvalTraceUsesAuthoritativeDecisionAndReceiptAfterLeaseEnds() {
    String c = conversation();
    TaskView task = submit(c, UUID.randomUUID().toString(), "审批执行记录");
    var lease = tasks.claim().orElseThrow();
    String itemId = UUID.randomUUID().toString();
    var item =
        com.donts.backend.agent.application.execution.dto.ExecutionItem.builder()
            .id(itemId)
            .taskId(task.id())
            .callId("approval-call")
            .kind("tool")
            .name("apply_document_candidate")
            .status("running")
            .preview("确认文章")
            .outputPreview("")
            .startedAt(java.time.Instant.now())
            .revision(1)
            .build();
    history.toolExecution(
        lease,
        new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
            item, "{}", "", false, false));
    String proposal = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO agent_proposals(id,owner_id,task_id,run_id,call_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,body) VALUES(?,?,?,?,?,'document_create',?,0,1,'test','digest','pending',now()+interval '1 hour','{}')",
        proposal,
        owner,
        task.id(),
        lease.runId(),
        "approval-call",
        UUID.randomUUID().toString());
    var paused = item.toBuilder().status("unknown").revision(2).build();
    history.toolExecution(
        lease,
        new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
            paused, "{}", "[Awaiting external execution]", false, false));
    assertThat(conversations.events(owner, c, 0))
        .anySatisfy(
            event -> {
              assertThat(event.payload().executionItem()).isNotNull();
              assertThat(event.payload().executionItem().status())
                  .isEqualTo("waiting_confirmation");
            });
    tasks.finish(lease, null, "approval_required");
    assertThat(history.executionItem(owner, task.id(), itemId).item().status())
        .isEqualTo("waiting_confirmation");
    String receipt =
        "{\"action\":\"document_create\",\"targetId\":\"saved-doc\",\"operationId\":\"op\",\"revision\":1,\"resultHash\":\"hash\",\"changedBlockIds\":[]}";
    jdbc.update(
        "UPDATE agent_proposals SET status='applied',receipt=?::jsonb WHERE id=?",
        receipt,
        proposal);
    var detail = history.executionItem(owner, task.id(), itemId);
    assertThat(detail.item().status()).isEqualTo("completed");
    assertThat(detail.output()).contains("saved-doc", "document_create", "revision");
    assertThat(detail.item().errorCode()).isNull();
    assertThat(history.executionItems(owner, task.id(), null).items().getFirst())
        .isEqualTo(detail.item());
    for (String status : java.util.List.of("rejected", "expired", "cancelled", "conflicted")) {
      jdbc.update("UPDATE agent_proposals SET status=?,receipt=NULL WHERE id=?", status, proposal);
      assertThat(history.executionItem(owner, task.id(), itemId).item().status())
          .isEqualTo("rejected");
      assertThat(history.executionItem(owner, task.id(), itemId).output()).contains(status);
    }
    jdbc.update("UPDATE agent_proposals SET status='unknown' WHERE id=?", proposal);
    assertThat(history.executionItem(owner, task.id(), itemId).item().status())
        .isEqualTo("unknown");
    jdbc.update("UPDATE agent_proposals SET goal_revision=2 WHERE id=?", proposal);
    assertThat(history.executionItem(owner, task.id(), itemId).item().status())
        .isEqualTo("unknown");
    assertThat(history.executionItem(owner, task.id(), itemId).output())
        .isEqualTo("[Awaiting external execution]");
  }

  @Test
  void executionHistoryIsOwnerScopedPagedFencedAndSurvivesResync() {
    String c = conversation();
    TaskView admitted = submit(c, UUID.randomUUID().toString(), "执行时间线");
    var lease = tasks.claim().orElseThrow();
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    streams.delta(lease, "早前说明。");
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    streams.delta(lease, "当前回答。");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().currentText())
        .isEqualTo("当前回答。");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().messageHistory().items())
        .extracting("text")
        .contains("早前说明。");
    String last = null;
    for (int n = 0; n < 23; n++) {
      String id = UUID.randomUUID().toString();
      var item =
          com.donts.backend.agent.application.execution.dto.ExecutionItem.builder()
              .id(id)
              .taskId(admitted.id())
              .callId("call-" + n)
              .kind("tool")
              .name("search_knowledge")
              .status("running")
              .preview("MySQL")
              .outputPreview("")
              .startedAt(java.time.Instant.now())
              .revision(1)
              .build();
      history.toolExecution(
          lease,
          new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
              item, "{\"query\":\"MySQL\"}", "", false, false));
      if (n == 0) {
        var ended =
            item.toBuilder().status("needs_correction").outputPreview("更换关键词").revision(2).build();
        var detail =
            new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
                ended, "{\"query\":\"MySQL\"}", "large-result-body", false, false);
        history.toolExecution(lease, detail);
        long sequence = conversations.snapshot(owner, c).sequence();
        history.toolExecution(lease, detail);
        history.toolExecution(
            lease,
            new com.donts.backend.agent.application.execution.dto.ExecutionItemDetail(
                item, "", "", false, false));
        assertThat(conversations.snapshot(owner, c).sequence()).isEqualTo(sequence);
        assertThat(history.executionItem(owner, admitted.id(), id).item().status())
            .isEqualTo("needs_correction");
      }
      last = id;
    }
    var page = history.executionItems(owner, admitted.id(), null);
    assertThat(page.items()).hasSize(20);
    assertThat(history.executionItems(owner, admitted.id(), page.nextCursor()).items()).hasSize(3);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(page))
        .doesNotContain("large-result-body");
    assertThat(conversations.events(owner, c, 0))
        .anySatisfy(event -> assertThat(event.payload().executionItem()).isNotNull());
    String itemId = last;
    assertThatThrownBy(() -> history.executionItem("other-owner", admitted.id(), itemId))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> history.executionItems("other-owner", admitted.id(), null))
        .isInstanceOf(BusinessException.class);
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    assertThat(history.executionItem(owner, admitted.id(), itemId).item().status())
        .isEqualTo("unknown");
    var pending = history.executionItem(owner, admitted.id(), itemId);
    assertThatThrownBy(() -> history.toolExecution(lease, pending))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void largeWriteFileArgumentsFitBudgetTraceAndFrameworkCheckpointStorage() throws Exception {
    String c = conversation();
    var task = submit(c, UUID.randomUUID().toString(), "大工具参数存储");
    var lease = tasks.claim().orElseThrow();
    String content = "合成正文，用于验证大参数。\n".repeat(2_100);
    var arguments = Map.<String, Object>of("path", "probe.txt", "content", content);
    byte[] encoded = JsonUtils.toCanonicalJson(arguments).getBytes(StandardCharsets.UTF_8);
    assertThat(encoded.length).isGreaterThan(65_536);
    String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(encoded));
    var tool = ToolUseBlock.builder().id("large-call").name("write_file").input(arguments).build();

    budgets.reserveTool(lease, tool.getName(), tool.getId(), hash, false, false);
    var trace = new ToolExecutionTrace(history, lease, List.of(tool));
    trace.finishDirect(tool.getId(), "{\"status\":\"completed\"}", null);
    var page = history.executionItems(owner, task.id(), null);
    assertThat(page.items())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.status()).isEqualTo("completed");
              assertThat(item.preview()).isEqualTo("probe.txt");
              var persisted = history.executionItem(owner, task.id(), item.id());
              assertThat(persisted.input()).hasSize(4_096);
              assertThat(persisted.inputTruncated()).isTrue();
            });

    var state = new FencedAgentStateStore(framework, fence, lease);
    state.save(owner, lease.runId(), "synthetic-large-arguments", new TextState(content));
    assertThat(state.get(owner, lease.runId(), "synthetic-large-arguments", TextState.class))
        .contains(new TextState(content));
  }

  @Test
  void conversationAttentionHasPreciseOwnerScopedTaskAndActionableProposalTargets() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "待执行");
    String queued =
        com.donts.backend.common.json.JsonUtils.toJson(conversations.conversations(owner));
    assertThat(queued).contains("\"attention\"").contains("\"taskId\":\"" + first.id() + "\"");
    assertThat(queued).doesNotContain("completedTasks", "pendingApprovals", "activeTasks");
    var lease = tasks.claim().orElseThrow();
    jdbc.update("UPDATE agent_tasks SET status='waiting_confirmation' WHERE id=?", first.id());
    String valid = UUID.randomUUID().toString();
    for (String status : java.util.List.of("pending", "executing", "unknown")) {
      String id = status.equals("pending") ? valid : UUID.randomUUID().toString();
      jdbc.update(
          "INSERT INTO agent_proposals(id,owner_id,task_id,run_id,call_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,body) VALUES(?,?,?,?,?,'document_create',?,0,1,?,'digest',?,now()+interval '1 hour','{}')",
          id,
          owner,
          first.id(),
          lease.runId(),
          id,
          UUID.randomUUID().toString(),
          status,
          status);
    }
    String current =
        com.donts.backend.common.json.JsonUtils.toJson(
            conversations.snapshot(owner, c).conversation());
    assertThat(current).contains(valid).contains("\"kind\":\"approval\"");
    assertThat(current).doesNotContain("executing", "unknown");
    jdbc.update(
        "UPDATE agent_proposals SET expires_at=now()-interval '1 second' WHERE id=?", valid);
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(
                conversations.snapshot(owner, c).conversation()))
        .doesNotContain(valid);
    jdbc.update(
        "UPDATE agent_proposals SET expires_at=now()+interval '1 hour',goal_revision=2 WHERE id=?",
        valid);
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(
                conversations.snapshot(owner, c).conversation()))
        .doesNotContain(valid);
    jdbc.update("UPDATE agent_tasks SET status='completed' WHERE id=?", first.id());
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(conversations.conversations(owner)))
        .doesNotContain(first.id());
    assertThat(conversations.conversations(UUID.randomUUID().toString())).isEmpty();
  }

  @Test
  void unifiedTaskCompletesWithoutRubricOrReceiptsAndDoesNotResolveKind() {
    String c = conversation();
    String op = UUID.randomUUID().toString();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(op)
                .goal("统一任务")
                .build());
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.goalRevision()).isEqualTo(1L);
    finishAssessed(lease, "直接回答即可完成");
    var saved = conversations.snapshot(owner, c).tasks().getFirst();
    assertThat(saved.status()).isEqualTo("completed");
    assertThat(
            tasks
                .admitted(
                    TaskAdmissionQuery.builder()
                        .ownerId(owner)
                        .conversationId(c)
                        .operationId(op)
                        .goal("统一任务")
                        .build())
                .orElseThrow()
                .id())
        .isEqualTo(task.id());
    assertThat(conversations.events(owner, c, 0)).noneMatch(e -> e.kind().equals("kind_resolved"));
  }

  @Test
  void concurrentIdempotentAdmissionAndOwnerIsolation() {
    String c = conversation();
    String operation = UUID.randomUUID().toString();
    var first = CompletableFuture.supplyAsync(() -> submit(c, operation, "中文目标"));
    var second = CompletableFuture.supplyAsync(() -> submit(c, operation, "中文目标"));
    assertThat(first.join().id()).isEqualTo(second.join().id());
    assertThat(conversations.snapshot(owner, c).tasks()).hasSize(1);
    assertThatThrownBy(() -> submit(c, operation, "其他目标"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThatThrownBy(() -> conversations.snapshot("outsider", c))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> conversations.events("outsider", c, 0))
        .isInstanceOf(BusinessException.class);
    String firstTaskId = first.join().id();
    assertThatThrownBy(() -> tasks.cancel("outsider", firstTaskId))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void incompleteOutcomeKeepsExplanationWithoutCreatingSuccessResult() {
    String conversationId = conversation();
    var task = submit(conversationId, UUID.randomUUID().toString(), "写文章");
    var lease = tasks.claim().orElseThrow();
    String deliveryId =
        tasks.deliveryRequirements(owner, task.id(), lease.goalRevision()).getFirst().deliveryId();
    var incompleteItem =
        DeliveryItem.builder()
            .deliveryId(deliveryId)
            .kind("answer")
            .label("回复用户请求")
            .required(true)
            .status(DeliveryStatus.INCOMPLETE.getCode())
            .reason("document_candidate_pending")
            .build();
    var assessment =
        new DeliveryAssessment(
            DeliveryVerdict.BLOCKED,
            List.of(incompleteItem),
            null,
            null,
            "document_candidate_pending");
    tasks.finish(lease, assessment, null);
    var saved =
        conversations.snapshot(owner, conversationId).tasks().stream()
            .filter(value -> value.id().equals(task.id()))
            .findFirst()
            .orElseThrow();
    assertThat(saved.status()).isEqualTo("blocked");
    assertThat(saved.answer()).isNull();
    assertThat(saved.blocker()).isEqualTo("document_candidate_pending");
    assertThat(saved.deliveries())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.status()).isEqualTo("incomplete");
              assertThat(item.reason()).isEqualTo("document_candidate_pending");
            });
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_task_results WHERE task_id=?",
                Integer.class,
                task.id()))
        .isZero();
  }

  @Test
  void durableBudgetAndFencingRejectRequestBeyondFrozenLimitAndStaleFrameworkWrites() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "budget");
    var lease = tasks.claim().orElseThrow();
    for (int i = 0; i < 128; i++)
      budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    assertThatThrownBy(() -> budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_BUDGET_EXHAUSTED));
    var guarded = new FencedAgentStateStore(framework, fence, lease);
    guarded.save(owner, lease.runId(), "contract", new TextState("持久内容"));
    assertThat(
            framework.get(owner, lease.taskId(), "contract", TextState.class).orElseThrow().text())
        .isEqualTo("持久内容");
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    String expiredRunId = lease.runId();
    TextState staleState = new TextState("旧执行");
    assertThatThrownBy(() -> guarded.saveIfVersion(owner, expiredRunId, "contract", staleState, 1))
        .isInstanceOf(BusinessException.class);
    finishAssessed(lease, "不得提交");
    tasks.recoverExpired();
    var restored = conversations.snapshot(owner, c).tasks().getFirst();
    assertThat(restored.status()).isEqualTo("blocked");
    assertThat(restored.answer()).isNull();
    assertThat(restored.modelRequests()).isEqualTo(128);
    assertThat(restored.blocker()).isEqualTo("execution_interrupted");
  }

  @Test
  void stopWaitsForExecutionAndQueueCannotChangeGoalOrOverwriteResult() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "原始目标");
    var lease = tasks.claim().orElseThrow();
    streams.delta(lease, "片段");
    var queued = submit(c, UUID.randomUUID().toString(), "后续目标");
    assertThat(tasks.claim()).isEmpty();
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().goal()).isEqualTo("原始目标");
    assertThat(tasks.cancel(owner, first.id()).status()).isEqualTo("stopping");
    finishAssessed(lease, "迟到回答");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("cancelled");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().messageHistory().items())
        .extracting("text")
        .contains("片段");
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(queued.id());
    finishAssessed(next, "正式回答");
    finishAssessed(lease, "旧执行");
    assertThat(conversations.snapshot(owner, c).tasks().getLast().answer()).isEqualTo("正式回答");
  }

  @Test
  void resultCheckAndReplayAreAtomicAndCursorExpiryRequestsSnapshot() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "问题");
    var lease = tasks.claim().orElseThrow();
    streams.delta(lease, "中");
    streams.delta(lease, "文");
    var before = conversations.snapshot(owner, c);
    finishAssessed(lease, "中文");
    var after = conversations.snapshot(owner, c);
    assertThat(after.tasks().getFirst().status()).isEqualTo("completed");
    assertThat(conversations.events(owner, c, before.sequence()))
        .extracting(AgentEventView::kind)
        .containsExactly("message_closed", "result");
    assertThat(
            jdbc.queryForObject(
                "SELECT completion_check->>'policy' FROM agent_task_results WHERE task_id=?",
                String.class,
                lease.taskId()))
        .isEqualTo("delivery_assessment_v2");
    long futureSequence = after.sequence() + 1;
    assertThatThrownBy(() -> conversations.events(owner, c, futureSequence))
        .isInstanceOf(BusinessException.class);
    jdbc.update(
        "UPDATE agent_events SET expires_at=now()-interval '1 second' WHERE conversation_id=? AND kind='message_delta'",
        c);
    assertThatThrownBy(() -> conversations.events(owner, c, 0))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_RESYNC_REQUIRED));
    jdbc.update(
        "DELETE FROM agent_events WHERE conversation_id=? AND sequence<=?", c, before.sequence());
    assertThatThrownBy(() -> conversations.events(owner, c, 0))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.AGENT_RESYNC_REQUIRED));
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().answer()).isEqualTo("中文");
  }

  @Test
  void queuedTaskFreezesSuccessfulPreviousAnswerOnlyWhenClaimed() {
    String c = conversation();
    var first = submit(c, UUID.randomUUID().toString(), "我叫小明");
    var active = tasks.claim().orElseThrow();
    var queued = submit(c, UUID.randomUUID().toString(), "我刚才叫什么");
    finishAssessed(active, "你叫小明");
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(queued.id());
    assertThat(tasks.loadRunInput(next).history().exchanges())
        .singleElement()
        .satisfies(
            exchange -> {
              assertThat(exchange.taskId()).isEqualTo(first.id());
              assertThat(exchange.question()).isEqualTo("我叫小明");
              assertThat(exchange.answer()).isEqualTo("你叫小明");
            });
    assertThat(
            jdbc.queryForObject(
                "SELECT context_json->0->>'answer' FROM agent_runs WHERE id=?",
                String.class,
                next.runId()))
        .isEqualTo("你叫小明");
    finishAssessed(next, "小明");
  }

  @Test
  void noAnswerOrPersistenceFailureNeverCompletesTask() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "问题");
    var lease = tasks.claim().orElseThrow();
    finishAssessed(lease, "");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("blocked");
    String c2 = conversation();
    submit(c2, UUID.randomUUID().toString(), "回滚");
    var next = tasks.claim().orElseThrow();
    jdbc.execute(
        "CREATE FUNCTION agent_test_reject_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test only'; END $$");
    jdbc.execute(
        "CREATE TRIGGER agent_test_reject_result BEFORE INSERT ON agent_task_results FOR EACH ROW EXECUTE FUNCTION agent_test_reject_result()");
    try {
      assertThatThrownBy(() -> finishAssessed(next, "回答")).isInstanceOf(RuntimeException.class);
      assertThat(conversations.snapshot(owner, c2).tasks().getFirst().status())
          .isEqualTo("running");
      assertThat(
              jdbc.queryForObject(
                  "SELECT count(*) FROM agent_task_results WHERE task_id=?",
                  Integer.class,
                  next.taskId()))
          .isZero();
    } finally {
      jdbc.execute("DROP TRIGGER agent_test_reject_result ON agent_task_results");
      jdbc.execute("DROP FUNCTION agent_test_reject_result()");
      tasks.finish(next, null, "test_finished");
    }
  }

  @Test
  void steeringIsRevisionedIdempotentAndRetainsAuthorizationBudget() {
    String c = conversation();
    var original = submit(c, UUID.randomUUID().toString(), "研究原始目标");
    var lease = tasks.claim().orElseThrow();
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    String operation = UUID.randomUUID().toString();
    var steered = tasks.steer(session, original.id(), operation, 1, "只分析风险", List.of());
    assertThat(steered.goalRevision()).isEqualTo(2);
    assertThat(tasks.steer(session, original.id(), operation, 1, "只分析风险", List.of()).goalRevision())
        .isEqualTo(2);
    assertThatThrownBy(() -> streams.delta(lease, "旧目标输出")).isInstanceOf(BusinessException.class);
    finishAssessed(lease, "旧目标结果");
    var next = tasks.claim().orElseThrow();
    assertThat(next.taskId()).isEqualTo(original.id());
    assertThat(next.goalRevision()).isEqualTo(2);
    assertThat(tasks.loadRunInput(next).goal()).contains("研究原始目标", "只分析风险");
    for (int n = 0; n < 127; n++)
      budgets.reserveModel(next, java.util.UUID.randomUUID().toString(), 1);
    assertThatThrownBy(() -> budgets.reserveModel(next, java.util.UUID.randomUUID().toString(), 1))
        .isInstanceOf(BusinessException.class);
    finishAssessed(next, "新版结果");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().answer()).isEqualTo("新版结果");
    String completedTaskId = original.id();
    String lateSteeringOperation = UUID.randomUUID().toString();
    assertThatThrownBy(
            () ->
                tasks.steer(session, completedTaskId, lateSteeringOperation, 2, "迟到引导", List.of()))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void fileRequirementsPersistAcrossSteeringAndBlockAnswerOnlyCompletion() {
    String c = conversation();
    var original =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("把周报整理成我能带走的版本")
                .requestedOutputs(List.of(new RequestedOutput("reports/weekly.custom", null)))
                .build());
    assertThat(original.deliveries())
        .extracting(DeliveryItem::label)
        .contains("reports/weekly.custom");
    var lease = tasks.claim().orElseThrow();
    var steered =
        tasks.steer(
            session,
            original.id(),
            UUID.randomUUID().toString(),
            1,
            "也把统计明细给我",
            List.of(new RequestedOutput("sales.csv", null)));
    assertThat(steered.deliveries())
        .extracting(DeliveryItem::label)
        .contains("reports/weekly.custom", "sales.csv");
    finishAssessed(lease, "旧目标的回答");
    var next = tasks.claim().orElseThrow();
    assertThat(next.goalRevision()).isEqualTo(2L);
    finishAssessed(next, "已处理");

    TaskView saved = tasks.findView(owner, original.id()).orElseThrow();
    assertThat(saved.status()).isEqualTo("blocked");
    assertThat(saved.blocker()).isEqualTo("output_missing");
    assertThat(saved.deliveries().stream().filter(item -> "output".equals(item.kind())))
        .hasSize(2)
        .allMatch(item -> item.statusEnum() == DeliveryStatus.INCOMPLETE);
  }

  @Test
  void explicitResumePreservesTaskIdentityAndCumulativeUsageButNewAuthorizationIsIdempotent() {
    String c = conversation();
    var original = submit(c, UUID.randomUUID().toString(), "恢复目标");
    var lease = tasks.claim().orElseThrow();
    budgets.reserveModel(lease, java.util.UUID.randomUUID().toString(), 1);
    streams.delta(lease, "中断内容");
    new FencedAgentStateStore(framework, fence, lease)
        .save(owner, lease.runId(), "checkpoint", new TextState("框架断点"));
    String unresolvedProposal = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO agent_proposals(id,owner_id,task_id,run_id,call_id,kind,target_id,base_revision,goal_revision,summary,digest,status,expires_at,body) VALUES(?,?,?,?,?,'document_create',?,0,1,'test','digest','unknown',now()+interval '1 hour','{}')",
        unresolvedProposal,
        owner,
        original.id(),
        lease.runId(),
        "unverified",
        UUID.randomUUID().toString());
    tasks.finish(lease, null, "execution_interrupted");
    assertThat(tasks.findView(owner, original.id()).orElseThrow().canResume()).isFalse();
    assertThat(conversations.events(owner, c, 0).getLast().payload().task().canResume()).isFalse();
    String operation = UUID.randomUUID().toString();
    assertThatThrownBy(() -> tasks.resume(session, original.id(), operation, 1))
        .isInstanceOf(BusinessException.class);

    var transaction =
        new org.springframework.transaction.support.TransactionTemplate(transactionManager);
    transaction.executeWithoutResult(
        ignored -> {
          jdbc.update(
              "UPDATE agent_proposals SET status='rejected' WHERE id=?", unresolvedProposal);
          events.appendTask(owner, original.id(), ConversationEventKind.APPROVAL);
        });
    assertThat(tasks.findView(owner, original.id()).orElseThrow().canResume()).isTrue();
    assertThat(conversations.events(owner, c, 0).getLast().payload().task().canResume()).isTrue();
    assertThat(
            jdbc.update(
                "UPDATE agent_task_deliveries SET status='unknown' WHERE task_id=? AND goal_revision=1 AND kind='answer'",
                original.id()))
        .isEqualTo(1);
    assertThat(tasks.findView(owner, original.id()).orElseThrow().canResume()).isFalse();
    assertThatThrownBy(() -> tasks.resume(session, original.id(), operation, 1))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.update(
                "UPDATE agent_task_deliveries SET status='pending' WHERE task_id=? AND goal_revision=1 AND kind='answer'",
                original.id()))
        .isEqualTo(1);

    SessionReference outsiderSession = new SessionReference("outsider", "x");
    String interruptedTaskId = original.id();
    assertThatThrownBy(() -> tasks.resume(outsiderSession, interruptedTaskId, operation, 1))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.resume(session, original.id(), operation, 1).status()).isEqualTo("queued");
    TaskView replay = tasks.resume(session, original.id(), operation, 1);
    assertThat(replay.id()).isEqualTo(original.id());
    assertThat(replay.canResume()).isFalse();
    var resumed = tasks.claim().orElseThrow();
    assertThat(resumed.taskId()).isEqualTo(original.id());
    assertThat(tasks.loadRunInput(resumed).previousOutput()).contains("中断内容");
    var recovered =
        new FencedAgentStateStore(framework, fence, resumed)
            .get(owner, resumed.runId(), "checkpoint", TextState.class)
            .orElseThrow();
    assertThat(recovered.text()).isEqualTo("框架断点");
    FencedAgentStateStore expiredStore = new FencedAgentStateStore(framework, fence, lease);
    String expiredRunId = lease.runId();
    TextState staleState = new TextState("旧worker");
    assertThatThrownBy(() -> expiredStore.save(owner, expiredRunId, "checkpoint", staleState))
        .isInstanceOf(BusinessException.class);
    for (int n = 0; n < 12; n++)
      budgets.reserveModel(resumed, java.util.UUID.randomUUID().toString(), 1);
    finishAssessed(resumed, "最终结果");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().modelRequests()).isEqualTo(13);
  }

  @Test
  void toolBudgetIsDurableAndExpiredWorkerCannotRecordMaterialsOrPlan() {
    String c = conversation();
    submit(c, UUID.randomUUID().toString(), "知识工具");
    var lease = tasks.claim().orElseThrow();
    for (int n = 0; n < 512; n++)
      budgets.reserveTool(
          lease,
          "search_knowledge",
          java.util.UUID.randomUUID().toString(),
          "a".repeat(64),
          false,
          false);
    assertThatThrownBy(
            () ->
                budgets.reserveTool(
                    lease,
                    "read_document",
                    java.util.UUID.randomUUID().toString(),
                    "a".repeat(64),
                    false,
                    false))
        .isInstanceOf(BusinessException.class);
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().toolCalls()).isEqualTo(512);
    history.plan(lease, "- 阅读资料\n- 核对结果");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().plan()).contains("核对结果");
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    assertThatThrownBy(() -> history.plan(lease, "旧计划")).isInstanceOf(BusinessException.class);
  }

  @Test
  void frozenOwnedMaterialSurvivesArticleChangeAndCompletionRequiresActualReading() {
    var content = knowledge.parseMarkdown("原始知识正文", java.util.List.of()).content();
    var doc =
        knowledge.createDocument(owner, UUID.randomUUID().toString(), "研究资料", content, null, null);
    String c = conversation();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("研究问题")
                .contextMaterials(java.util.List.of(materials.freeze(owner, doc.id())))
                .build());
    var lease = tasks.claim().orElseThrow();
    var frozen = task.materials().getFirst();
    String taskId = task.id();
    String materialId = frozen.id();
    String documentId = doc.id();
    assertThatThrownBy(() -> taskMaterials.readMaterial("outsider", taskId, materialId))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> materials.freeze("outsider", documentId))
        .isInstanceOf(BusinessException.class);
    knowledge.saveDocument(
        owner,
        doc.id(),
        doc.revision(),
        doc.title(),
        knowledge.parseMarkdown("新的正文", java.util.List.of()).content());
    var page = materials.read(lease, doc.id(), 0);
    assertThat(page.material().revision()).isEqualTo(doc.revision());
    assertThat(page.text()).contains("原始知识正文").doesNotContain("新的正文");
    history.plan(lease, "核对资料并综合结论");
    finishAssessed(lease, "研究结论 [来源](dontskb-material:" + frozen.id() + ")；未核验外网。");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("completed");
    String c2 = conversation();
    var notRead =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c2)
                .operationId(UUID.randomUUID().toString())
                .goal("不得编造阅读")
                .contextMaterials(java.util.List.of(materials.freeze(owner, doc.id())))
                .build());
    var second = tasks.claim().orElseThrow();
    history.plan(second, "计划");
    finishAssessed(
        second, "伪造依据 [来源](dontskb-material:" + notRead.materials().getFirst().id() + ")");
    assertThat(conversations.snapshot(owner, c2).tasks().getFirst().status()).isEqualTo("blocked");

    String c3 = conversation();
    submit(c3, UUID.randomUUID().toString(), "无引用回答");
    var plain = tasks.claim().orElseThrow();
    finishAssessed(plain, "普通回答");
    assertThat(conversations.snapshot(owner, c3).tasks().getFirst().status())
        .isEqualTo("completed");

    String c4 = conversation();
    submit(c4, UUID.randomUUID().toString(), "引用外部任务材料");
    var foreign = tasks.claim().orElseThrow();
    finishAssessed(foreign, "[来源](dontskb-material:" + frozen.id() + ")");
    assertThat(conversations.snapshot(owner, c4).tasks().getFirst().status()).isEqualTo("blocked");
  }

  @Test
  void appliesLatestQueuedTextOnceAndWithdrawCannotStopClaimedTask() {
    String c = conversation();
    var active = submit(c, UUID.randomUUID().toString(), "先执行此任务");
    tasks.claim().orElseThrow();
    var queued = submit(c, UUID.randomUUID().toString(), "初次输入");
    assertThat(queued.canManageQueuedTask()).isTrue();
    assertThat(queued.canApplyQueuedText()).isTrue();
    var edited = tasks.editQueued(session, queued.id(), UUID.randomUUID().toString(), 1, "最新输入");
    String operation = UUID.randomUUID().toString();
    var stale = new QueueAction(operation, 1, "apply", active.id(), 1L);
    assertThatThrownBy(() -> tasks.queueAction(session, queued.id(), stale))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.findView(owner, queued.id()).orElseThrow().status()).isEqualTo("queued");
    var action = new QueueAction(operation, edited.goalRevision(), "apply", active.id(), 1L);
    var applied = tasks.queueAction(session, queued.id(), action);
    assertThat(applied.status()).isEqualTo("cancelled");
    assertThat(applied.queueDisposition()).isEqualTo("applied");
    assertThat(tasks.queueAction(session, queued.id(), action)).isEqualTo(applied);
    var conflicting = new QueueAction(operation, edited.goalRevision(), "withdraw", null, null);
    assertThatThrownBy(() -> tasks.queueAction(session, queued.id(), conflicting))
        .isInstanceOf(BusinessException.class);
    var snapshot = conversations.snapshot(owner, c);
    assertThat(snapshot.tasks())
        .filteredOn(t -> t.id().equals(active.id()))
        .singleElement()
        .satisfies(
            t -> {
              assertThat(t.goalRevision()).isEqualTo(2);
              assertThat(t.goal()).contains("最新输入").doesNotContain("初次输入");
            });
    assertThat(snapshot.messages())
        .filteredOn(m -> active.id().equals(m.linkedTaskId()))
        .singleElement()
        .satisfies(m -> assertThat(m.content()).isEqualTo("最新输入"));

    var withdraw = new QueueAction(UUID.randomUUID().toString(), 2, "withdraw", null, null);
    assertThatThrownBy(() -> tasks.queueAction(session, active.id(), withdraw))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.findView(owner, active.id()).orElseThrow().status()).isEqualTo("running");

    var anotherQueued = submit(c, UUID.randomUUID().toString(), "撤回排队输入");
    var remove = new QueueAction(UUID.randomUUID().toString(), 1, "withdraw", null, null);
    assertThat(tasks.queueAction(session, anotherQueued.id(), remove).queueDisposition())
        .isEqualTo("removed");
    assertThat(tasks.queueAction(session, anotherQueued.id(), remove).queueDisposition())
        .isEqualTo("removed");
    assertThat(tasks.claim()).isEmpty();
  }

  @Test
  void failedQueueApplyRollsBackSourceAndCanBeRetried() {
    String c = conversation();
    var running = submit(c, UUID.randomUUID().toString(), "原目标");
    var activeLease = tasks.claim().orElseThrow();
    var queued = submit(c, UUID.randomUUID().toString(), "排队的补充");
    var revised =
        tasks.steer(session, running.id(), UUID.randomUUID().toString(), 1, "先补充", List.of());
    String operation = UUID.randomUUID().toString();

    long before = conversations.currentSequence(owner, c);
    var staleTarget = new QueueAction(operation, 1, "apply", running.id(), 1L);
    assertThatThrownBy(() -> tasks.queueAction(session, queued.id(), staleTarget))
        .isInstanceOf(BusinessException.class);
    assertThat(conversations.currentSequence(owner, c)).isEqualTo(before);
    assertThat(tasks.findView(owner, queued.id()).orElseThrow()).isEqualTo(queued);

    var apply = new QueueAction(operation, 1, "apply", running.id(), revised.goalRevision());
    var applied = tasks.queueAction(session, queued.id(), apply);
    assertThat(conversations.events(owner, c, before))
        .anySatisfy(
            event -> {
              assertThat(event.taskId()).isEqualTo(queued.id());
              assertThat(event.payload().task()).isEqualTo(applied);
            });

    tasks.finish(activeLease, null, null);
    var previouslyRun = tasks.findView(owner, running.id()).orElseThrow();
    assertThat(previouslyRun.status()).isEqualTo("queued");
    assertThat(previouslyRun.canManageQueuedTask()).isFalse();
    assertThat(previouslyRun.canApplyQueuedText()).isFalse();
    var remove =
        new QueueAction(
            UUID.randomUUID().toString(), previouslyRun.goalRevision(), "withdraw", null, null);
    assertThatThrownBy(() -> tasks.queueAction(session, running.id(), remove))
        .isInstanceOf(BusinessException.class);
    assertThat(tasks.findView(owner, running.id()).orElseThrow().status()).isEqualTo("queued");
  }

  @Test
  void queueApplyRejectsPinnedSkillsAndTargetsOutsideTheConversation() {
    String c = conversation();
    String other = conversation();
    var otherTask = submit(other, UUID.randomUUID().toString(), "另一个会话的执行");
    assertThat(tasks.claim().orElseThrow().taskId()).isEqualTo(otherTask.id());
    var active = submit(c, UUID.randomUUID().toString(), "当前会话的执行");
    var activeLease = tasks.claim().orElseThrow();
    assertThat(activeLease.taskId()).isEqualTo(active.id());
    var plain = submit(c, UUID.randomUUID().toString(), "普通排队内容");
    var crossConversation =
        new QueueAction(UUID.randomUUID().toString(), 1, "apply", otherTask.id(), 1L);
    assertThatThrownBy(() -> tasks.queueAction(session, plain.id(), crossConversation))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThat(tasks.findView(owner, plain.id()).orElseThrow()).isEqualTo(plain);

    var pinned =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("带技能的等待项")
                .skillIds(List.of("builtin:technical-writing"))
                .build());
    assertThat(pinned.canManageQueuedTask()).isTrue();
    assertThat(pinned.canApplyQueuedText()).isFalse();
    var attempt = new QueueAction(UUID.randomUUID().toString(), 1, "apply", active.id(), 1L);
    assertThatThrownBy(() -> tasks.queueAction(session, pinned.id(), attempt))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThat(tasks.findView(owner, pinned.id()).orElseThrow()).isEqualTo(pinned);

    String proposalId = UUID.randomUUID().toString();
    jdbc.update(
        """
        INSERT INTO agent_proposals(id, owner_id, task_id, run_id, call_id, kind, target_id,
            base_revision, goal_revision, summary, digest, status, expires_at, body)
        VALUES (?, ?, ?, ?, ?, 'document_create', ?, 0, 1, '测试外部写入', 'digest', 'executing',
            now() + interval '1 hour', '{}')
        """,
        proposalId,
        owner,
        active.id(),
        activeLease.runId(),
        proposalId,
        UUID.randomUUID().toString());
    assertThatThrownBy(() -> tasks.queueAction(session, plain.id(), attempt))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThat(tasks.findView(owner, plain.id()).orElseThrow()).isEqualTo(plain);

    tasks.cancel(owner, active.id());
    assertThatThrownBy(() -> tasks.queueAction(session, plain.id(), attempt))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThat(tasks.findView(owner, plain.id()).orElseThrow()).isEqualTo(plain);
  }

  @Test
  void withdrawRacingWithClaimCannotStopNewlyRunningTask() throws Exception {
    String c = conversation();
    var queued = submit(c, UUID.randomUUID().toString(), "等待调度的消息");
    var claimed = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var transaction =
        new org.springframework.transaction.support.TransactionTemplate(transactionManager);
    var worker =
        CompletableFuture.runAsync(
            () ->
                transaction.executeWithoutResult(
                    status -> {
                      assertThat(tasks.claim().orElseThrow().taskId()).isEqualTo(queued.id());
                      claimed.countDown();
                      try {
                        if (!release.await(10, TimeUnit.SECONDS)) {
                          throw new IllegalStateException("Timed out waiting to commit claim");
                        }
                      } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                        throw new IllegalStateException(interrupted);
                      }
                    }));
    var request =
        new QueueAction(
            UUID.randomUUID().toString(), queued.goalRevision(), "withdraw", null, null);
    assertThat(claimed.await(10, TimeUnit.SECONDS)).isTrue();
    var withdraw =
        CompletableFuture.supplyAsync(() -> tasks.queueAction(session, queued.id(), request));
    try {
      assertThatThrownBy(() -> withdraw.get(200, TimeUnit.MILLISECONDS))
          .isInstanceOf(java.util.concurrent.TimeoutException.class);
    } finally {
      release.countDown();
    }
    worker.get(10, TimeUnit.SECONDS);
    assertThatThrownBy(() -> withdraw.get(10, TimeUnit.SECONDS))
        .hasCauseInstanceOf(BusinessException.class);
    var running = tasks.findView(owner, queued.id()).orElseThrow();
    assertThat(running.status()).isEqualTo("running");
    assertThat(running.queueDisposition()).isNull();
  }

  @Test
  void readsTaskEventsRecordedBeforeQueueFieldsWereIntroduced() {
    String c = conversation();
    var queued = submit(c, UUID.randomUUID().toString(), "升级前写入");
    jdbc.update(
        """
        UPDATE agent_events
        SET payload = jsonb_set(payload, '{task}', (payload->'task') - 'canApplyQueuedText' - 'canManageQueuedTask')
        WHERE conversation_id = ? AND task_id = ? AND payload->'task' IS NOT NULL
        """,
        c,
        queued.id());
    assertThat(conversations.events(owner, c, 0))
        .filteredOn(event -> event.payload().task() != null)
        .singleElement()
        .satisfies(
            event -> {
              assertThat(event.payload().task().id()).isEqualTo(queued.id());
              assertThat(event.payload().task().canManageQueuedTask()).isNull();
            });
  }

  @Test
  void queuedEditingIsRevisionedAndStaleActionsCannotChangeNewGoal() {
    String c = conversation();
    var task = submit(c, UUID.randomUUID().toString(), "原始排队");
    String operation = UUID.randomUUID().toString();
    var edited = tasks.editQueued(session, task.id(), operation, 1, "编辑后的目标");
    assertThat(edited.goalRevision()).isEqualTo(2);
    assertThat(tasks.editQueued(session, task.id(), operation, 1, "编辑后的目标").goal())
        .isEqualTo("编辑后的目标");
    String taskId = task.id();
    String staleEditingOperation = UUID.randomUUID().toString();
    assertThatThrownBy(() -> tasks.editQueued(session, taskId, staleEditingOperation, 1, "旧目标"))
        .isInstanceOf(BusinessException.class);
    var lease = tasks.claim().orElseThrow();
    assertThat(tasks.loadRunInput(lease).goal()).isEqualTo("编辑后的目标");
  }

  @Test
  void publicKnowledgeEditsKeepBlockIdentityAndExposeImmutableSuccessfulOperationReceipt() {
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "待修改文章",
            knowledge.parseMarkdown("旧正文", java.util.List.of()).content(),
            null,
            null);
    var tree =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(doc.content()), java.util.Map.class);
    var editor = (java.util.Map<?, ?>) tree.get("editor");
    var first = (java.util.Map<?, ?>) ((java.util.List<?>) editor.get("content")).getFirst();
    String block = (String) ((java.util.Map<?, ?>) first.get("attrs")).get("blockId");
    var plan =
        new com.donts.backend.knowledge.api.edit.ContentEditPlan(
            UUID.randomUUID().toString(),
            doc.revision(),
            null,
            java.util.List.of(
                new com.donts.backend.knowledge.api.edit.ContentEditOperation.Text(
                    block, "旧正文", "新正文", 1)));
    var preview = edits.preview(owner, doc.id(), plan);
    assertThat(knowledge.renderMarkdown(preview.candidate().content()).markdown()).contains("新正文");
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(preview.candidate().content()))
        .contains(block);
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision());
    var result =
        edits.commit(
            owner,
            doc.id(),
            new com.donts.backend.knowledge.api.edit.CommitContentEdit(
                plan, preview.preview().digest()));
    assertThat(result.revision()).isEqualTo(doc.revision() + 1);
    assertThat(edits.receipt(owner, doc.id(), plan.operationId()).orElseThrow().revision())
        .isEqualTo(result.revision());
    String documentId = doc.id();
    String operationId = plan.operationId();
    assertThatThrownBy(() -> edits.receipt("outsider", documentId, operationId))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void immutableProposalWaitsForHumanAndConfirmationHasOneAtomicReceipt() {
    liveSession();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "审批文章",
            knowledge.parseMarkdown("原始文字", java.util.List.of()).content(),
            null,
            null);
    String c = conversation();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("改为新标题")
                .build());
    var lease = tasks.claim().orElseThrow();
    var command =
        com.donts.backend.agent.application.content.dto.CandidateCommand.builder()
            .mode(com.donts.backend.agent.application.content.dto.CandidateMode.EDIT)
            .documentId(doc.id())
            .baseRevision((long) doc.revision())
            .title("提案标题")
            .operations(java.util.List.of())
            .build();
    var candidate = documentCandidates.prepare(lease, "call-one", command);
    var proposal =
        documentCandidates
            .request(
                lease,
                "ask-one",
                candidate.candidateId(),
                candidate.candidateVersion(),
                candidate.digest())
            .proposal();
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("审批文章");
    assertThat(documentCandidates.prepare(lease, "call-one", command).candidateId())
        .isEqualTo(candidate.candidateId());
    var duplicateRequest =
        documentCandidates.request(
            lease,
            "ask-one",
            candidate.candidateId(),
            candidate.candidateVersion(),
            candidate.digest());
    assertThat(duplicateRequest.proposal()).isNull();
    assertThat(duplicateRequest.diagnostic()).isNotNull();
    assertThat(
            documentCandidates
                .inspect(lease, candidate.candidateId(), candidate.candidateVersion())
                .proposalId())
        .isEqualTo(proposal.id());
    tasks.finish(lease, null, "approval_required");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status())
        .isEqualTo("waiting_confirmation");
    assertThat(tasks.claim()).isEmpty();
    assertThat(conversations.snapshot(owner, c).conversation().attention())
        .anyMatch(a -> proposal.id().equals(a.proposalId()));
    var receipt =
        approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(receipt.status()).isEqualTo("applied");
    assertThat(conversations.snapshot(owner, c).conversation().attention())
        .noneMatch(a -> proposal.id().equals(a.proposalId()));
    assertThat(approvals.inspect(owner, proposal.id()).receipt()).isNotNull();
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision() + 1);
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("queued");
    var checking = tasks.claim().orElseThrow();
    assertThat(checking.taskId()).isEqualTo(task.id());
    finishAssessed(checking, "仅执行首个提案不能代表目标已完成");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status()).isEqualTo("completed");
    assertThat(
            approvals
                .confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest())
                .receipt())
        .isEqualTo(receipt.receipt());
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision() + 1);
    String proposalId = proposal.id();
    assertThatThrownBy(() -> approvals.inspect("outsider", proposalId))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void interruptedArticleEditResumesFromCommittedSegmentAndReusesThePreparedNextCandidate() {
    liveSession();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "编辑断点",
            knowledge.parseMarkdown("第一段旧稿\n\n第二段旧稿", List.of()).content(),
            null,
            null);
    var blocks = doc.content().editor().children();
    String firstId = blocks.getFirst().blockId();
    String lastId = blocks.getLast().blockId();
    String conversationId = conversation();
    submit(conversationId, UUID.randomUUID().toString(), "依次改写两个段落");
    var reading = tasks.claim().orElseThrow();
    var snapshot = knowledge.readSnapshot(owner, doc.id());
    documentReads.record(reading, snapshot.id(), snapshot.title(), snapshot.revision());
    tasks.finish(reading, null, "model_request_timeout");
    var readProgress = tasks.findView(owner, reading.taskId()).orElseThrow().editProgress();
    assertThat(readProgress.readBeforeSave()).isTrue();
    assertThat(readProgress.savedSegments()).isZero();
    assertThat(readProgress.lastSavedRevision()).isNull();
    tasks.resume(session, reading.taskId(), UUID.randomUUID().toString(), reading.goalRevision());
    var lease = tasks.claim().orElseThrow();
    var firstCommand =
        articleSegment(
            doc.id(), doc.revision(), firstId, "第一段旧稿", "第一段定稿", new EditSegment(1, "第一节", "第二节"));
    var first = documentCandidates.prepare(lease, "part-1", firstCommand);
    var proposal =
        documentCandidates
            .request(
                lease, "approve-1", first.candidateId(), first.candidateVersion(), first.digest())
            .proposal();
    assertThat(EditSegments.saved(approvals.editProposals(lease), lease.goalRevision())).isEmpty();
    assertThat(
            documentCandidates
                .prepare(lease, "pending-retry", firstCommand)
                .issues()
                .getFirst()
                .code())
        .isEqualTo("edit_awaiting_decision");
    tasks.finish(lease, null, "approval_required");
    var start = new CompletableFuture<Void>();
    java.util.function.Supplier<com.donts.backend.agent.application.approval.dto.OperationReceipt>
        confirm =
            () ->
                approvals
                    .confirm(
                        session, proposal.id(), UUID.randomUUID().toString(), proposal.digest())
                    .receipt();
    var left = start.thenApplyAsync(ignored -> confirm.get());
    var right = start.thenApplyAsync(ignored -> confirm.get());
    start.complete(null);
    var receipt = left.orTimeout(10, TimeUnit.SECONDS).join();
    assertThat(right.orTimeout(10, TimeUnit.SECONDS).join()).isEqualTo(receipt);
    assertThat(receipt.segment()).isEqualTo(firstCommand.segment());
    assertThat(receipt.revision()).isEqualTo(doc.revision() + 1);

    var running = tasks.claim().orElseThrow();
    tasks.finish(running, null, "model_request_timeout");
    var progress = tasks.findView(owner, running.taskId()).orElseThrow().editProgress();
    assertThat(progress.savedSegments()).isOne();
    assertThat(progress.readBeforeSave()).isFalse();
    assertThat(progress.lastSavedRevision()).isEqualTo(receipt.revision());
    assertThat(progress.lastSavedLabel()).isEqualTo("第一节");
    assertThat(progress.nextSegmentLabel()).isEqualTo("第二节");
    assertThat(progress.nextDocumentId()).isEqualTo(doc.id());
    assertThat(conversations.snapshot(owner, conversationId).tasks().getFirst().editProgress())
        .isEqualTo(progress);
    tasks.resume(session, lease.taskId(), UUID.randomUUID().toString(), lease.goalRevision());
    var resumed = tasks.claim().orElseThrow();
    assertThat(documentCandidates.editCheckpoint(resumed).saved().toString())
        .contains("第一节", "第二节", receipt.operationId());
    assertThat(
            documentCandidates
                .prepare(resumed, "replay-part-1", firstCommand)
                .issues()
                .getFirst()
                .code())
        .isEqualTo("edit_segment_conflict");
    assertThat(documentCandidates.editCheckpoint(resumed).resumeRevision(doc.id(), doc.revision()))
        .isEqualTo(receipt.revision());
    var secondCommand =
        articleSegment(
            doc.id(),
            receipt.revision(),
            lastId,
            "第二段旧稿",
            "第二段定稿",
            new EditSegment(2, "第二节", null));
    var second = documentCandidates.prepare(resumed, "part-2", secondCommand);
    var ref =
        modelReferences.issue(
            resumed, "candidate", second.candidateId(), second.candidateVersion(), second.digest());
    tasks.finish(resumed, null, "model_request_timeout");
    tasks.resume(session, lease.taskId(), UUID.randomUUID().toString(), lease.goalRevision());
    var last = tasks.claim().orElseThrow();
    assertThat(documentCandidates.editCheckpoint(last).prepared().toString())
        .contains(ref.ref(), "第二节");
    assertThat(documentCandidates.prepare(last, "part-2-new-call", secondCommand))
        .isEqualTo(second);
    var next =
        documentCandidates
            .request(
                last, "approve-2", second.candidateId(), second.candidateVersion(), second.digest())
            .proposal();
    tasks.finish(last, null, "approval_required");
    var finalReceipt =
        approvals
            .confirm(session, next.id(), UUID.randomUUID().toString(), next.digest())
            .receipt();
    assertThat(finalReceipt.revision()).isEqualTo(doc.revision() + 2);
    assertThat(finalReceipt.changedBlockIds()).contains(lastId);
    assertThat(
            com.donts.backend.common.json.JsonUtils.toJson(
                knowledge.readSnapshot(owner, doc.id()).content()))
        .contains("第一段定稿", "第二段定稿")
        .doesNotContain("旧稿");
    assertThat(EditSegments.saved(approvals.editProposals(last), last.goalRevision())).hasSize(2);
    assertThat(EditSegments.saved(approvals.editProposals(last), last.goalRevision() + 1))
        .isEmpty();
  }

  private CandidateCommand articleSegment(
      String doc, long revision, String block, String before, String after, EditSegment segment) {
    return CandidateCommand.builder()
        .mode(CandidateMode.EDIT)
        .documentId(doc)
        .baseRevision(revision)
        .segment(segment)
        .operations(
            List.of(
                Map.of(
                    "type",
                    "replace_text",
                    "blockId",
                    block,
                    "text",
                    before,
                    "replacement",
                    after)))
        .build();
  }

  @Test
  void elevenConfirmedArticleSegmentsSurviveResumeWithoutConsumingPendingApprovalSlots() {
    liveSession();
    var initial =
        java.util.stream.IntStream.rangeClosed(1, 11)
            .mapToObj(i -> "第" + i + "节旧稿")
            .collect(java.util.stream.Collectors.joining("\n\n"));
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "十一节",
            knowledge.parseMarkdown(initial, List.of()).content(),
            null,
            null);
    var blocks = doc.content().editor().children();
    submit(conversation(), UUID.randomUUID().toString(), "按节改写十一段");
    long revision = doc.revision();
    for (int i = 1; i <= 11; i++) {
      var lease = tasks.claim().orElseThrow();
      if (i == 11) {
        tasks.finish(lease, null, "model_request_timeout");
        tasks.resume(session, lease.taskId(), UUID.randomUUID().toString(), lease.goalRevision());
        lease = tasks.claim().orElseThrow();
      }
      String label = "第" + i + "节";
      String next = i < 11 ? "第" + (i + 1) + "节" : null;
      var command =
          articleSegment(
              doc.id(),
              revision,
              blocks.get(i - 1).blockId(),
              label + "旧稿",
              label + "定稿",
              new EditSegment(i, label, next));
      var candidate = documentCandidates.prepare(lease, "edit-" + i, command);
      var proposal =
          documentCandidates
              .request(
                  lease,
                  "apply-" + i,
                  candidate.candidateId(),
                  candidate.candidateVersion(),
                  candidate.digest())
              .proposal();
      tasks.finish(lease, null, "approval_required");
      var applied =
          approvals.confirm(
              session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
      assertThat(applied.receipt().revision()).isEqualTo(++revision);
    }
    var lease = tasks.claim().orElseThrow();
    assertThat(EditSegments.saved(approvals.editProposals(lease), lease.goalRevision()))
        .hasSize(11);
    assertThat(knowledge.readSnapshot(owner, doc.id()).revision()).isEqualTo(doc.revision() + 11);
    var ordinary = new CreateProposalContent(UUID.randomUUID().toString(), "独立交付", "正文");
    var proposal = approvals.freezeCreate(lease, "ordinary-create", ordinary);
    tasks.finish(lease, null, "approval_required");
    approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    var remaining = tasks.claim().orElseThrow();
    for (int i = 0; i < 9; i++) {
      var draft = new CreateProposalContent(UUID.randomUUID().toString(), "暂存待批", "正文");
      approvals.freezeCreate(remaining, "pending-" + i, draft);
    }
    var overQuota = new CreateProposalContent(UUID.randomUUID().toString(), "待批", "内容");
    assertThatThrownBy(() -> approvals.freezeCreate(remaining, "over-quota", overQuota))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
  }

  @Test
  void articleConflictAndCancellationNeverRewriteProposalOrCommitUnapprovedContent() {
    liveSession();
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "原标题",
            knowledge.parseMarkdown("正文", java.util.List.of()).content(),
            null,
            null);
    String c = conversation();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(c)
            .operationId(UUID.randomUUID().toString())
            .goal("改标题")
            .build());
    var lease = tasks.claim().orElseThrow();
    var command =
        com.donts.backend.agent.application.content.dto.CandidateCommand.builder()
            .mode(com.donts.backend.agent.application.content.dto.CandidateMode.EDIT)
            .documentId(doc.id())
            .baseRevision((long) doc.revision())
            .title("候选")
            .operations(java.util.List.of())
            .build();
    var candidate = documentCandidates.prepare(lease, "conflict", command);
    var proposal =
        documentCandidates
            .request(
                lease,
                "conflict-ask",
                candidate.candidateId(),
                candidate.candidateVersion(),
                candidate.digest())
            .proposal();
    tasks.finish(lease, null, "approval_required");
    knowledge.saveDocument(owner, doc.id(), doc.revision(), "别人已保存", doc.content());
    var conflict =
        approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(conflict.status()).isEqualTo("conflicted");
    assertThat(conflict.receipt()).isNull();
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("别人已保存");
    assertThat(approvals.inspect(owner, proposal.id()).digest()).isEqualTo(proposal.digest());
    String second = conversation();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(second)
            .operationId(UUID.randomUUID().toString())
            .goal("另一个修改")
            .build());
    var another = tasks.claim().orElseThrow();
    var cancelCandidate =
        documentCandidates.prepare(
            another,
            "cancel",
            com.donts.backend.agent.application.content.dto.CandidateCommand.builder()
                .mode(com.donts.backend.agent.application.content.dto.CandidateMode.EDIT)
                .documentId(doc.id())
                .baseRevision(2L)
                .title("不应提交")
                .operations(java.util.List.of())
                .build());
    var pending =
        documentCandidates
            .request(
                another,
                "cancel-ask",
                cancelCandidate.candidateId(),
                cancelCandidate.candidateVersion(),
                cancelCandidate.digest())
            .proposal();
    tasks.finish(another, null, "approval_required");
    tasks.cancel(owner, another.taskId());
    assertThat(approvals.inspect(owner, pending.id()).status()).isEqualTo("cancelled");
    String pendingProposalId = pending.id();
    String pendingDigest = pending.digest();
    String cancelledConfirmationOperation = UUID.randomUUID().toString();
    assertThatThrownBy(
            () ->
                approvals.confirm(
                    session, pendingProposalId, cancelledConfirmationOperation, pendingDigest))
        .isInstanceOf(BusinessException.class);
    assertThat(knowledge.readSnapshot(owner, doc.id()).title()).isEqualTo("别人已保存");
  }

  @Test
  void steeringAnEditStartsFreshNativeIntentWithoutLosingPriorBudgetOrCheckpoint() {
    String c = conversation();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("旧编辑目标")
                .build());
    var old = tasks.claim().orElseThrow();
    budgets.reserveModel(old, java.util.UUID.randomUUID().toString(), 1);
    var oldStore = new FencedAgentStateStore(framework, fence, old);
    oldStore.save(owner, old.runId(), "intent", new TextState("过时的编辑工具调用"));
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "新的明确修改要求", List.of());
    tasks.finish(old, null, "execution_stopped");
    var next = tasks.claim().orElseThrow();
    assertThat(next.goalRevision()).isEqualTo(2);
    var currentStore = new FencedAgentStateStore(framework, fence, next);
    assertThat(currentStore.get(owner, next.runId(), "intent", TextState.class)).isEmpty();
    assertThat(framework.get(owner, task.id(), "intent", TextState.class).orElseThrow().text())
        .contains("过时");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().modelRequests()).isEqualTo(1);
    String oldRunId = old.runId();
    TextState staleState = new TextState("不得写入");
    assertThatThrownBy(() -> oldStore.save(owner, oldRunId, "intent", staleState))
        .isInstanceOf(BusinessException.class);
  }

  @Autowired com.donts.backend.agent.application.capture.port.CaptureGrantStore captureGrants;
  @Autowired com.donts.backend.capture.api.CaptureAgentApi captures;

  @Test
  void captureGrantIsDeviceScopedRevocableAndReceiptIsAtomicWithCaptureCreation() {
    liveSession();
    String c = conversation();
    String grant = UUID.randomUUID().toString();
    captureGrants.grant(session, c, grant, 600);
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(c)
            .operationId(UUID.randomUUID().toString())
            .goal("收集想法")
            .build());
    var lease = tasks.claim().orElseThrow();
    var note = captures.validateNote("想法", "未发布条目原文");
    var proposal = approvals.prepareCapture(lease, "capture-one", note);
    assertThat(approvals.tryAutoCapture(lease, proposal.id(), false)).isTrue();
    var applied = approvals.inspect(owner, proposal.id());
    assertThat(applied.status()).isEqualTo("applied");
    assertThat(captures.read(owner, applied.receipt().targetId()).text()).isEqualTo(note.text());
    assertThat(approvals.tryAutoCapture(lease, proposal.id(), false)).isTrue();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM captures WHERE owner_id=? AND kind='note'",
                Integer.class,
                owner))
        .isEqualTo(1);
    captureGrants.revoke(session, grant);
    var next = approvals.prepareCapture(lease, "capture-two", note);
    assertThat(approvals.tryAutoCapture(lease, next.id(), false)).isFalse();
    tasks.finish(lease, null, "approval_required");
    assertThat(conversations.snapshot(owner, c).tasks().getFirst().status())
        .isEqualTo("waiting_confirmation");
    var receipt =
        approvals.confirm(session, next.id(), UUID.randomUUID().toString(), next.digest());
    assertThat(receipt.receipt().action()).isEqualTo("capture_note");
    SessionReference outsiderSession = new SessionReference("outsider", session.digest());
    assertThatThrownBy(() -> captureGrants.list(outsiderSession, c))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void captureGrantCannotBeAddedAfterAdmissionOrInheritedFromAnotherDevice() {
    liveSession();
    String c = conversation();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(c)
            .operationId(UUID.randomUUID().toString())
            .goal("新建条目")
            .build());
    captureGrants.grant(session, c, UUID.randomUUID().toString(), 600);
    var lease = tasks.claim().orElseThrow();
    var proposal = approvals.prepareCapture(lease, "late-grant", captures.validateNote(null, "内容"));
    assertThat(approvals.tryAutoCapture(lease, proposal.id(), false)).isFalse();
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    String proposalId = proposal.id();
    assertThatThrownBy(() -> approvals.tryAutoCapture(lease, proposalId, false))
        .isInstanceOf(BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM captures WHERE owner_id=?", Integer.class, owner))
        .isZero();
  }

  @Test
  void layeredMemorySettingsCorrectionUsesCasAndRevocationRedactsOldReceipts() {
    String quote = "以后用中文回答";
    RunLease run = preferenceRun(quote, quote);
    var evidence = new PreferenceEvidence("回答", null, "chinese", quote);
    assertThat(memories.observe(run, evidence)).isEqualTo(PreferenceOutcome.SAVED);
    var original = memories.list(owner).getFirst();
    finishAssessed(run, "完成");
    String correctionOperation = UUID.randomUUID().toString();
    assertThatThrownBy(
            () -> memories.correct(owner, UUID.randomUUID().toString(), original.id(), 2, "更正"))
        .isInstanceOf(BusinessException.class);
    var corrected = memories.correct(owner, correctionOperation, original.id(), 1, "我偏好简洁回答");
    assertThat(corrected.content()).isEqualTo("我偏好简洁回答");
    assertThat(memories.list("outsider")).isEmpty();
    var deleted =
        memories.revoke(owner, UUID.randomUUID().toString(), original.id(), corrected.revision());
    assertThat(deleted.content()).isEmpty();
    assertThat(memories.list(owner)).isEmpty();
    assertThat(memories.correct(owner, correctionOperation, original.id(), 1, "我偏好简洁回答").content())
        .isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_operations WHERE owner_id=? AND result::text LIKE '%偏好%'",
                Integer.class, owner))
        .isZero();
  }

  @Test
  void flywayV4SchemaIncludesV2TablesNullableEventTaskIdAndVersionedOutputs() {
    List<String> v2Tables =
        jdbc.queryForList(
            "SELECT table_name FROM information_schema.tables WHERE table_schema='public' "
                + "AND table_name IN ('agent_conversation_messages','agent_task_deliveries',"
                + "'agent_conversation_references','agent_task_material_reads')",
            String.class);
    assertThat(v2Tables)
        .containsExactlyInAnyOrder(
            "agent_conversation_messages",
            "agent_task_deliveries",
            "agent_conversation_references",
            "agent_task_material_reads");
    assertThat(
            jdbc.queryForObject(
                "SELECT is_nullable FROM information_schema.columns WHERE table_schema='public' "
                    + "AND table_name='agent_events' AND column_name='task_id'",
                String.class))
        .isEqualTo("YES");
    assertThat(
            jdbc.queryForList(
                "SELECT column_name FROM information_schema.columns WHERE table_schema='public' "
                    + "AND table_name='agent_workspace_outputs' AND column_name IN ('version','parent_output_id')",
                String.class))
        .containsExactlyInAnyOrder("version", "parent_output_id");
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' "
                    + "AND table_name='agent_proposals' AND column_name='delivery_id'",
                Integer.class))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' "
                    + "AND table_name='agent_tasks' AND column_name IN ('partial_text','execution_outcome')",
                Integer.class))
        .isZero();
  }

  @Test
  void concurrentFencingRejectsStaleLeaseWritesAndFinishWithoutOverwritingNewerTaskState() {
    String c = conversation();
    var task = submit(c, UUID.randomUUID().toString(), "并发围栏初始目标");
    var staleLease = tasks.claim().orElseThrow();
    tasks.steer(session, task.id(), UUID.randomUUID().toString(), 1, "并发围栏新版目标", List.of());
    // 1. steer 推进 goalRevision 后旧租约写入即被围栏拒绝；旧运行收尾应丢弃旧答复并重新入队。
    assertThatThrownBy(() -> fence.fenced(staleLease, () -> true))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
    tasks.finish(
        staleLease,
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "旧租约伪造回答", null, null),
        null);
    var activeLease = tasks.claim().orElseThrow();
    assertThat(activeLease.goalRevision()).isEqualTo(2L);
    assertThat(activeLease.fencing()).isGreaterThan(staleLease.fencing());

    // 2. 新租约领取推进 fencing 后，旧租约所有围栏写入与迟到 finish 均不得污染新状态。
    assertThatThrownBy(() -> fence.fenced(staleLease, () -> true))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
    assertThatThrownBy(() -> streams.delta(staleLease, "旧租约偷写"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
    assertThatThrownBy(() -> budgets.reserveModel(staleLease, UUID.randomUUID().toString(), 1))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));
    assertThatThrownBy(() -> tasks.saveDeliveries(staleLease, List.of(), List.of()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.AGENT_LEASE_LOST));

    finishAssessed(activeLease, "新版权威回答");
    tasks.finish(
        staleLease,
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "旧租约迟到覆盖", null, null),
        null);

    var saved = conversations.snapshot(owner, c).tasks().getFirst();
    assertThat(saved.status()).isEqualTo("completed");
    assertThat(saved.goalRevision()).isEqualTo(2L);
    assertThat(saved.answer()).isEqualTo("新版权威回答");
    assertThat(
            jdbc.queryForObject(
                "SELECT body FROM agent_task_results WHERE task_id=?", String.class, task.id()))
        .isEqualTo("新版权威回答");
  }

  @Test
  void duplicateProposalConfirmByReplayAndConcurrencyWritesFormalDocumentExactlyOnce()
      throws Exception {
    liveSession();
    // 1. 同一 operationId 重放确认只写入一份正式文档并返回相同回执。
    String c1 = conversation();
    submit(c1, UUID.randomUUID().toString(), "幂等重放新建文档");
    var lease1 = tasks.claim().orElseThrow();
    var candidate1 =
        documentCandidates.prepare(
            lease1,
            "create-replay",
            CandidateCommand.builder()
                .mode(CandidateMode.CREATE)
                .title("重放去重文档")
                .format("markdown")
                .body("仅允许落库一次。")
                .build());
    var proposal1 =
        documentCandidates
            .request(
                lease1,
                "ask-replay",
                candidate1.candidateId(),
                candidate1.candidateVersion(),
                candidate1.digest())
            .proposal();
    tasks.finish(lease1, null, "approval_required");

    String sameOp = UUID.randomUUID().toString();
    var firstConfirm = approvals.confirm(session, proposal1.id(), sameOp, proposal1.digest());
    var replayConfirm = approvals.confirm(session, proposal1.id(), sameOp, proposal1.digest());
    assertThat(firstConfirm.status()).isEqualTo("applied");
    assertThat(replayConfirm.receipt()).isEqualTo(firstConfirm.receipt());
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_documents WHERE owner_id=? AND title='重放去重文档'",
                Integer.class,
                owner))
        .isEqualTo(1);

    // 2. 并发不同 operationId 确认同一待审批提案也只写入一份正式文档。
    String c2 = conversation();
    submit(c2, UUID.randomUUID().toString(), "并发确认新建文档");
    var lease2 = tasks.claim().orElseThrow();
    var candidate2 =
        documentCandidates.prepare(
            lease2,
            "create-concurrent",
            CandidateCommand.builder()
                .mode(CandidateMode.CREATE)
                .title("并发去重文档")
                .format("markdown")
                .body("并发确认同样仅落库一次。")
                .build());
    var proposal2 =
        documentCandidates
            .request(
                lease2,
                "ask-concurrent",
                candidate2.candidateId(),
                candidate2.candidateVersion(),
                candidate2.digest())
            .proposal();
    tasks.finish(lease2, null, "approval_required");

    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch gate = new CountDownLatch(1);
    CompletableFuture<com.donts.backend.agent.application.approval.dto.ProposalSummary> left =
        CompletableFuture.supplyAsync(
            () -> {
              ready.countDown();
              try {
                if (!gate.await(10, TimeUnit.SECONDS)) {
                  throw new IllegalStateException("gate timeout");
                }
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(interrupted);
              }
              return approvals.confirm(
                  session, proposal2.id(), UUID.randomUUID().toString(), proposal2.digest());
            });
    CompletableFuture<com.donts.backend.agent.application.approval.dto.ProposalSummary> right =
        CompletableFuture.supplyAsync(
            () -> {
              ready.countDown();
              try {
                if (!gate.await(10, TimeUnit.SECONDS)) {
                  throw new IllegalStateException("gate timeout");
                }
              } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(interrupted);
              }
              return approvals.confirm(
                  session, proposal2.id(), UUID.randomUUID().toString(), proposal2.digest());
            });
    assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
    gate.countDown();
    var leftResult = left.get(15, TimeUnit.SECONDS);
    var rightResult = right.get(15, TimeUnit.SECONDS);
    assertThat(leftResult.status()).isEqualTo("applied");
    assertThat(rightResult.status()).isEqualTo("applied");
    assertThat(leftResult.receipt().targetId()).isEqualTo(rightResult.receipt().targetId());
    assertThat(leftResult.receipt().operationId()).isEqualTo(rightResult.receipt().operationId());
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_documents WHERE owner_id=? AND title='并发去重文档'",
                Integer.class,
                owner))
        .isEqualTo(1);
  }

  @Test
  void partialDeliveryPersistsOpenableOutputAndDeliveryRowWhenLaterRequirementFails() {
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "后续未完成的文章",
            knowledge.parseMarkdown("原始内容", List.of()).content(),
            null,
            null);
    String c = conversation();
    String editDeliveryId = UUID.randomUUID().toString();
    var editRequirement =
        EditRequirement.builder()
            .deliveryId(editDeliveryId)
            .goalRevision(1L)
            .label("更新目标文章")
            .documentId(doc.id())
            .baseRevision(doc.revision())
            .required(true)
            .build();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(c)
                .operationId(UUID.randomUUID().toString())
                .goal("产出图表并更新文章")
                .initialDeliveries(List.of(editRequirement))
                .build());
    var lease = tasks.claim().orElseThrow();

    String assetId = UUID.randomUUID().toString();
    String outputId = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO assets(id,owner_id,object_key,file_name,content_type,size_bytes,sha256,state,created_at) "
            + "VALUES(?,?,?,?,?,?,?,'stored',now())",
        assetId,
        owner,
        "agent/" + owner + "/partial/report.png",
        "report.png",
        "image/png",
        256L,
        "c".repeat(64));
    Instant now = Instant.now();
    workspaceOutputs.upsert(
        owner,
        c,
        task.id(),
        lease.goalRevision(),
        UUID.randomUUID().toString(),
        WorkspaceOutputView.builder()
            .id(outputId)
            .relativePath("outputs/report.png")
            .workspacePath("outputs/report.png")
            .fileName("report.png")
            .role("output")
            .contentType("image/png")
            .size(256L)
            .sha256("c".repeat(64))
            .assetId(assetId)
            .sourceKind("explicit")
            .version(1)
            .createdAt(now)
            .updatedAt(now)
            .build());

    DeliveryAssessment assessment =
        taskDelivery.assess(
            tasks.loadRunInput(lease),
            new EngineRunResult.Failed("later_step_failed", "后续步骤失败", null));
    assertThat(assessment.verdict()).isEqualTo(DeliveryVerdict.PARTIAL_DELIVERED);
    assertThat(assessment.hasDeliveredItems()).isTrue();
    tasks.finish(lease, assessment, null);

    var saved = conversations.snapshot(owner, c).tasks().getFirst();
    assertThat(saved.status()).isEqualTo("blocked");
    assertThat(saved.blocker()).isEqualTo("later_step_failed");
    assertThat(saved.deliveries())
        .anySatisfy(
            item -> {
              assertThat(item.kind()).isEqualTo("output");
              assertThat(item.status()).isEqualTo("delivered");
              assertThat(item.ref()).isInstanceOf(OutputRef.class);
              OutputRef ref = (OutputRef) item.ref();
              assertThat(ref.outputId()).isEqualTo(outputId);
              assertThat(workspaceOutputs.findById(owner, task.id(), ref.outputId())).isPresent();
            })
        .anySatisfy(
            item -> {
              assertThat(item.deliveryId()).isEqualTo(editDeliveryId);
              assertThat(item.kind()).isEqualTo("document_edit");
              assertThat(item.status()).isEqualTo("incomplete");
            });
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_task_deliveries WHERE task_id=? AND status='delivered'",
                Integer.class,
                task.id()))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_task_deliveries WHERE task_id=?",
                Integer.class,
                task.id()))
        .isEqualTo(2);
  }

  @Test
  void manualConversationTitleSurvivesBothFirstActivityPathsAndRemainsOwnerScoped() {
    String messageConversation = conversation();
    String taskConversation = conversation();
    var renamed = conversations.renameConversation(owner, messageConversation, "新对话");
    assertThat(renamed.sequence()).isZero();
    assertThat(renamed.title()).isEqualTo("新对话");
    assertThat(conversations.renameConversation(owner, messageConversation, "新对话"))
        .isEqualTo(renamed);
    conversations.renameConversation(owner, taskConversation, "手动标题");

    var message =
        ConversationMessageCommand.builder()
            .conversationId(messageConversation)
            .ownerId(owner)
            .operationId(UUID.randomUUID().toString())
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .content("这条消息不会改变已经手动设定的名称")
            .action(ConversationMessageAction.STATUS_QUERY)
            .build();
    conversations.appendMessage(message);
    var firstTask = submit(taskConversation, UUID.randomUUID().toString(), "这项任务也不会改变手动标题");

    assertThat(conversations.snapshot(owner, messageConversation).conversation().title())
        .isEqualTo("新对话");
    assertThat(conversations.snapshot(owner, taskConversation).conversation().title())
        .isEqualTo("手动标题");
    assertThatThrownBy(
            () -> conversations.renameConversation("another-owner", messageConversation, "越权"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    assertThat(conversations.renameConversation(owner, messageConversation, "已有消息的对话").title())
        .isEqualTo("已有消息的对话");
    String automaticConversation = conversation();
    var automaticTask = submit(automaticConversation, UUID.randomUUID().toString(), "首条任务自动标题");
    assertThat(conversations.snapshot(owner, automaticConversation).conversation().title())
        .isEqualTo("首条任务自动标题");
    tasks.cancel(owner, firstTask.id());
    tasks.cancel(owner, automaticTask.id());
  }

  @Test
  void concurrentFirstTaskAndRenameAlwaysKeepTheManualTitle() throws Exception {
    String id = conversation();
    var start = new CompletableFuture<Void>();
    var enqueue =
        start.thenApplyAsync(ignored -> submit(id, UUID.randomUUID().toString(), "并发提交的首条任务"));
    var rename =
        start.thenApplyAsync(ignored -> conversations.renameConversation(owner, id, "并发手动标题"));
    start.complete(null);
    var task = enqueue.get(10, TimeUnit.SECONDS);
    assertThat(rename.get(10, TimeUnit.SECONDS).title()).isEqualTo("并发手动标题");
    assertThat(conversations.snapshot(owner, id).conversation().title()).isEqualTo("并发手动标题");
    tasks.cancel(owner, task.id());
  }

  @Test
  void standaloneConversationMessagesAndTaskEventsShareMonotonicSequenceInSnapshot() {
    String c = conversation();
    var userAsk =
        conversations.appendMessage(
            ConversationMessageCommand.builder()
                .conversationId(c)
                .ownerId(owner)
                .operationId(UUID.randomUUID().toString())
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .content("当前状态如何？")
                .action(ConversationMessageAction.STATUS_QUERY)
                .build());
    var statusReply =
        conversations.appendMessage(
            ConversationMessageCommand.builder()
                .conversationId(c)
                .ownerId(owner)
                .role(ConversationMessageRole.ASSISTANT)
                .kind(ConversationMessageKind.STATUS_REPLY)
                .content("目前没有运行中的任务。")
                .build());

    var task = submit(c, UUID.randomUUID().toString(), "执行具体任务");
    var lease = tasks.claim().orElseThrow();
    streams.delta(lease, "执行中片段");
    finishAssessed(lease, "任务已完成");

    var clarifyAsk =
        conversations.appendMessage(
            ConversationMessageCommand.builder()
                .conversationId(c)
                .ownerId(owner)
                .operationId(UUID.randomUUID().toString())
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .content("第二轮追问进度")
                .action(ConversationMessageAction.STATUS_QUERY)
                .build());
    var clarification =
        conversations.appendMessage(
            ConversationMessageCommand.builder()
                .conversationId(c)
                .ownerId(owner)
                .role(ConversationMessageRole.ASSISTANT)
                .kind(ConversationMessageKind.STATUS_REPLY)
                .content("前序任务已完成。")
                .build());

    List<Long> sequences =
        jdbc.queryForList(
            "SELECT sequence FROM agent_events WHERE conversation_id=? ORDER BY sequence ASC",
            Long.class,
            c);
    assertThat(sequences).isNotEmpty();
    for (int i = 1; i < sequences.size(); i++) {
      assertThat(sequences.get(i)).isGreaterThan(sequences.get(i - 1));
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_events WHERE conversation_id=? AND task_id IS NULL AND kind='message'",
                Integer.class,
                c))
        .isEqualTo(4);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_events WHERE conversation_id=? AND task_id=?",
                Integer.class,
                c,
                task.id()))
        .isGreaterThanOrEqualTo(4);

    var snapshot = conversations.snapshot(owner, c);
    assertThat(snapshot.sequence()).isEqualTo(sequences.getLast());
    assertThat(snapshot.messages())
        .extracting("id")
        .containsExactly(userAsk.id(), statusReply.id(), clarifyAsk.id(), clarification.id());
    assertThat(snapshot.messages()).allSatisfy(msg -> assertThat(msg.linkedTaskId()).isNull());
    assertThat(snapshot.tasks()).singleElement().extracting("id").isEqualTo(task.id());
  }

  @Test
  void contextCompactionPersistsExecutionItemsCompactionMetaHistoryAnchorAndForkInheritance() {
    liveSession();
    // 1. 验证显式 contextWindowTokens 随模型配置 JSONB 往返持久化。
    var provider =
        modelProviders.create(
            session,
            com.donts.backend.agent.application.model.dto.ModelProviderCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Window Provider")
                .apiStyle("responses")
                .baseUrl("https://api.openai.com/v1")
                .apiKey("sk-test-window-key")
                .useProxy(false)
                .build());
    var profile =
        modelProfiles.create(
            owner,
            com.donts.backend.agent.application.model.dto.ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Explicit Window Model")
                .providerId(provider.id())
                .modelName("gpt-5")
                .enabled(true)
                .reasoningSummary(false)
                .maxOutputTokens(8_192)
                .contextWindowTokens(196_608)
                .requestTimeoutSeconds(180)
                .build());
    assertThat(profile.options().contextWindowTokens()).isEqualTo(196_608);

    // 2. 验证任务内 L2 压缩记录（kind='compaction'）可落库并按详情接口回读。
    String c = conversation();
    var firstTask = submit(c, UUID.randomUUID().toString(), "整理后端设计");
    var firstLease = tasks.claim().orElseThrow();
    String compactionItemId = UUID.randomUUID().toString();
    ExecutionItem compactionItem =
        ExecutionItem.builder()
            .id(compactionItemId)
            .taskId(firstTask.id())
            .callId("compaction-call-1")
            .kind(ExecutionItemKind.COMPACTION.getCode())
            .name("context_compaction")
            .status("completed")
            .preview("释放约 24k tokens · 压缩 4 轮（阈值触发）")
            .outputPreview("已压缩摘要")
            .durationMillis(640L)
            .startedAt(Instant.now().minusSeconds(1))
            .finishedAt(Instant.now())
            .revision(1)
            .build();
    history.toolExecution(
        firstLease,
        new ExecutionItemDetail(
            compactionItem, "{\"reason\":\"threshold\"}", "## 任务内交接摘要\n保留 m1。", false, false));
    var loadedItem = history.executionItem(owner, firstTask.id(), compactionItemId);
    assertThat(loadedItem.item().kind()).isEqualTo("compaction");
    assertThat(loadedItem.output()).contains("保留 m1");
    finishAssessed(firstLease, "已完成第一轮设计整理。");

    // 3. 验证手动会话级压缩原子落库、左联 compactionMeta、SSE MESSAGE 推送与历史锚点截断。
    String opId = UUID.randomUUID().toString();
    var savedCompaction =
        conversationCompactions.saveWithMessage(
            SaveConversationCompactionCommand.builder()
                .id(UUID.randomUUID().toString())
                .messageId(UUID.randomUUID().toString())
                .conversationId(c)
                .ownerId(owner)
                .operationId(opId)
                .requestHash("hash-1")
                .anchorTaskId(firstTask.id())
                .anchorCreatedAt(
                    firstTask.createdAt() == null ? Instant.now() : firstTask.createdAt())
                .compactedTurns(1)
                .sourceChars(320)
                .summaryChars(28)
                .instruction("保留架构决策")
                .summaryText("## 会话交接摘要\n确认采用 V29 方案。")
                .build());
    assertThat(savedCompaction.sequence()).isGreaterThan(0L);
    assertThat(conversationCompactions.findByOperation(owner, c, opId)).isPresent();
    assertThat(conversationCompactions.findLatest(owner, c))
        .get()
        .extracting("id")
        .isEqualTo(savedCompaction.id());

    var snapshot = conversations.snapshot(owner, c);
    var summaryMsg =
        snapshot.messages().stream()
            .filter(msg -> msg.id().equals(savedCompaction.messageId()))
            .findFirst()
            .orElseThrow();
    assertThat(summaryMsg.role()).isEqualTo("system");
    assertThat(summaryMsg.kind()).isEqualTo("compaction_summary");
    assertThat(summaryMsg.compactionMeta()).isNotNull();
    assertThat(summaryMsg.compactionMeta().compactedTurns()).isEqualTo(1);
    assertThat(summaryMsg.compactionMeta().instruction()).isEqualTo("保留架构决策");

    var messageEvents =
        conversations.events(owner, c, 0).stream()
            .filter(
                event ->
                    "message".equals(event.kind())
                        && event.payload().message() != null
                        && savedCompaction.messageId().equals(event.payload().message().id()))
            .toList();
    assertThat(messageEvents).singleElement();
    assertThat(messageEvents.getFirst().payload().message().compactionMeta()).isNotNull();

    // 4. 锚点之后追加新任务，验证历史窗口仅保留新任务且携带 compactionSummary。
    var secondTask = submit(c, UUID.randomUUID().toString(), "继续补齐测试");
    var secondLease = tasks.claim().orElseThrow();
    var secondInput = tasks.loadRunInput(secondLease);
    assertThat(secondInput.history().compactionSummary()).contains("确认采用 V29 方案");
    assertThat(secondInput.history().exchanges()).isEmpty();
    finishAssessed(secondLease, "已完成测试补齐。");

    // 5. 在压缩点之后创建分支，验证分支历史保留 compaction_summary 并自动继承摘要。
    var branch =
        conversations.forkConversation(
            session,
            c,
            UUID.randomUUID().toString(),
            new ForkAnchor("task_answer", secondTask.id(), 1L));
    var forkHistory = conversations.forkHistory(owner, branch.id());
    assertThat(forkHistory)
        .anySatisfy(
            msg -> {
              assertThat(msg.role()).isEqualTo("system");
              assertThat(msg.kind()).isEqualTo("compaction_summary");
              assertThat(msg.content()).contains("确认采用 V29 方案");
            });
    var branchWindow = conversationWorkingSet.freezeHistory(owner, branch.id(), List.of());
    assertThat(branchWindow.compactionSummary()).contains("确认采用 V29 方案");
    assertThat(branchWindow.exchanges()).hasSize(1);
    assertThat(branchWindow.exchanges().getFirst().question()).isEqualTo("继续补齐测试");
  }

  static SessionReference activeSession(String owner) {
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    try {
      return new SessionReference(
          owner,
          java.util.HexFormat.of()
              .formatHex(
                  java.security.MessageDigest.getInstance("SHA-256")
                      .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
    } catch (java.security.NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  private void liveSession() {
    session = activeSession(owner);
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
  }

  public record TextState(String text) implements State {}
}
