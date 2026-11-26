package com.donts.backend.agent.v2;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.ConversationMessageRouter;
import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.conversation.ConversationReferences;
import com.donts.backend.agent.application.conversation.ConversationStatusResponder;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn.Action;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnModel;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

class ConversationMessageRoutingTest {
  /** 测试账号标识。 */
  private static final String OWNER_ID = "owner-1";

  /** 测试设备会话摘要。 */
  private static final String SESSION_DIGEST = "digest-1";

  /** 测试会话标识。 */
  private static final String CONVERSATION_ID = "00000000-0000-0000-0000-000000000401";

  /** 测试运行中任务标识。 */
  private static final String RUNNING_TASK_ID = "00000000-0000-0000-0000-000000000411";

  /** 测试受阻任务标识。 */
  private static final String BLOCKED_TASK_ID = "00000000-0000-0000-0000-000000000412";

  /** 测试已完成任务标识一。 */
  private static final String COMPLETED_TASK_ONE = "00000000-0000-0000-0000-000000000413";

  /** 测试已完成任务标识二。 */
  private static final String COMPLETED_TASK_TWO = "00000000-0000-0000-0000-000000000414";

  /** 测试新创建任务标识。 */
  private static final String NEW_TASK_ID = "00000000-0000-0000-0000-000000000415";

  /** 测试幂等操作标识一。 */
  private static final String OP_ONE = "00000000-0000-0000-0000-000000000501";

  /** 测试幂等操作标识二。 */
  private static final String OP_TWO = "00000000-0000-0000-0000-000000000502";

  /** 测试产物标识一。 */
  private static final String OUTPUT_ONE = "out-1";

  /** 测试周报文件名。 */
  private static final String WEEKLY_FILE = "周报.md";

  /** 测试自然继续指令。 */
  private static final String RESUME_PROMPT = "继续";

  /** 测试产物哈希一。 */
  private static final String SHA_ONE = "1".repeat(64);

  /** 测试产物哈希二。 */
  private static final String SHA_TWO = "2".repeat(64);

  /** 测试身份入口模拟对象。 */
  private ExecutionIdentity identity;

  /** 测试会话存储模拟对象。 */
  private ConversationStore conversations;

  /** 测试任务存储模拟对象。 */
  private TaskStore tasks;

  /** 测试执行历史只读存储模拟对象。 */
  private ExecutionHistoryStore executionHistory;

  /** 测试会话引用服务模拟对象。 */
  private ConversationReferences referenceService;

  /** 测试材料冻结服务模拟对象。 */
  private KnowledgeMaterials materials;

  /** 测试沙箱准入服务模拟对象。 */
  private SandboxAdmissions sandboxes;

  /** 工作区产物的精确版本读取。 */
  private WorkspaceOutputs workspaceOutputs;

  /** 被测会话消息路由服务。 */
  private ConversationMessageService service;

  /** 当前会话内存消息账本（支撑幂等重放与指纹核对）。 */
  private List<ConversationMessageView> storedMessages;

  /** 当前会话操作键到消息和指纹的映射表。 */
  private Map<String, StoredOperation> storedOperations;

  /** 当前会话递增事件序号计数器。 */
  private AtomicLong sequence;

  /** 当前测试会话身份引用。 */
  private SessionReference session;

  private final ConversationTurnModel turns = mock(ConversationTurnModel.class);

  @BeforeEach
  void setUp() {
    identity = mock(ExecutionIdentity.class);
    conversations = mock(ConversationStore.class);
    tasks = mock(TaskStore.class);
    executionHistory = mock(ExecutionHistoryStore.class);
    referenceService = mock(ConversationReferences.class);
    materials = mock(KnowledgeMaterials.class);
    sandboxes = mock(SandboxAdmissions.class);
    workspaceOutputs = mock(WorkspaceOutputs.class);

    storedMessages = new ArrayList<>();
    storedOperations = new LinkedHashMap<>();
    sequence = new AtomicLong(10L);
    session = new SessionReference(OWNER_ID, SESSION_DIGEST);

    when(identity.capture()).thenReturn(session);
    when(identity.isActive(session)).thenReturn(true);
    wireConversationStoreMemory();

    ConversationStatusResponder responder =
        new ConversationStatusResponder(conversations, executionHistory);
    ConversationMessageRouter router =
        new ConversationMessageRouter(conversations, identity, referenceService, turns);
    service =
        new ConversationMessageService(
            identity,
            conversations,
            tasks,
            responder,
            referenceService,
            materials,
            sandboxes,
            workspaceOutputs,
            immediateTransactions(),
            router,
            mock(
                com.donts.backend.agent.application.conversation.port.ConversationTurnQueue.class));
  }

  private void modelTurn(Action action, String text, String target, Long revision, Integer source) {
    var decision =
        ConversationTurn.Decision.builder()
            .action(action)
            .text(text)
            .taskId(target)
            .goalRevision(revision)
            .source(source)
            .build();
    when(turns.respond(eq(session), anyString(), any(), any(), isNull()))
        .thenReturn(new ConversationTurn(decision, null, 1L));
  }

  @Test
  void naturalAndExplicitStatusQueryReturnStandaloneStatusReplyWithZeroSideEffects() {
    OutputRef outRef = new OutputRef(RUNNING_TASK_ID, OUTPUT_ONE, 1, SHA_ONE, "draft.md");
    DeliveryItem delivered =
        DeliveryItem.builder()
            .deliveryId("del-1")
            .kind(DeliveryKind.OUTPUT.getCode())
            .label("初稿报告")
            .required(true)
            .status(DeliveryStatus.DELIVERED.getCode())
            .ref(outRef)
            .build();
    DeliveryItem remaining =
        DeliveryItem.builder()
            .deliveryId("del-2")
            .kind(DeliveryKind.ANSWER.getCode())
            .label("最终结论")
            .required(true)
            .status(DeliveryStatus.INCOMPLETE.getCode())
            .build();
    TaskView running =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("整理季度运营复盘")
            .goalRevision(1L)
            .status(TaskStatus.RUNNING.getCode())
            .currentAction("正在汇总关键指标")
            .deliveries(List.of(delivered, remaining))
            .build();
    stubSnapshot(List.of(running));
    modelTurn(Action.STATUS, null, RUNNING_TASK_ID, null, null);
    when(executionHistory.executionItems(OWNER_ID, RUNNING_TASK_ID, null))
        .thenReturn(
            new ExecutionItemPage(
                List.of(
                    ExecutionItem.builder()
                        .id("item-1")
                        .taskId(RUNNING_TASK_ID)
                        .name("search_knowledge")
                        .status(ExecutionItemStatus.COMPLETED.getCode())
                        .outputPreview("命中 3 篇相关文档")
                        .build()),
                null));

    MessageAcceptedView naturalReply =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("刚才那个任务进行得怎么样了？")
                .action(ConversationMessageAction.AUTO)
                .build());

    assertThat(naturalReply.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(naturalReply.task()).isNull();
    assertThat(naturalReply.userMessage().linkedTaskId()).isNull();
    assertThat(naturalReply.assistantMessage()).isNotNull();
    assertThat(naturalReply.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(naturalReply.assistantMessage().linkedTaskId()).isNull();
    assertThat(naturalReply.assistantMessage().content())
        .contains("整理季度运营复盘")
        .contains("正在汇总关键指标")
        .contains("search_knowledge")
        .contains("初稿报告")
        .contains("最终结论");
    assertThat(naturalReply.assistantMessage().references())
        .contains(new TaskRef(RUNNING_TASK_ID, 1L), outRef);

    MessageAcceptedView explicitReply =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_TWO)
                .content(null)
                .action(ConversationMessageAction.STATUS_QUERY)
                .targetTaskId(RUNNING_TASK_ID)
                .build());
    assertThat(explicitReply.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(explicitReply.task()).isNull();
    assertThat(explicitReply.userMessage().content()).isEqualTo("查询当前进展");
    assertThat(explicitReply.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());

    verifyNoInteractions(tasks, sandboxes, materials);
  }

  @Test
  void resumeResumesBlockedTaskAndProtectsUnresolvedExternalAction() {
    TaskView blocked =
        TaskView.builder()
            .id(BLOCKED_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("生成性能报告")
            .goalRevision(2L)
            .status(TaskStatus.BLOCKED.getCode())
            .blocker(TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode())
            .build();
    TaskView resumed =
        blocked.toBuilder().status(TaskStatus.QUEUED.getCode()).blocker(null).build();
    stubSnapshot(List.of(blocked));
    modelTurn(Action.RESUME, null, BLOCKED_TASK_ID, 2L, null);
    when(tasks.findView(OWNER_ID, BLOCKED_TASK_ID)).thenReturn(Optional.of(blocked));
    when(tasks.resume(session, BLOCKED_TASK_ID, OP_ONE, 2L)).thenReturn(resumed);

    MessageAcceptedView accepted =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content(RESUME_PROMPT)
                .action(ConversationMessageAction.AUTO)
                .build());

    assertThat(accepted.resolution()).isEqualTo(PostMessageResolution.TASK_RESUMED.getCode());
    assertThat(accepted.assistantMessage()).isNull();
    assertThat(accepted.task()).isEqualTo(resumed);
    assertThat(accepted.userMessage().linkedTaskId()).isEqualTo(BLOCKED_TASK_ID);
    verify(tasks).resume(session, BLOCKED_TASK_ID, OP_ONE, 2L);
    verify(tasks, never()).enqueue(any());

    // 若受阻任务存在结果未知的外部操作，自动“继续”仅返回核实提醒而不直接恢复。
    ProposalSummary unknownProp =
        ProposalSummary.builder()
            .id("prop-unknown")
            .taskId(BLOCKED_TASK_ID)
            .kind(ProposalKind.MCP_ACTION.getCode())
            .targetId("conn-1")
            .baseRevision(0L)
            .goalRevision(2L)
            .summary("发送外部通知")
            .digest("dig")
            .status(ProposalStatus.UNKNOWN.getCode())
            .build();
    TaskView blockedWithExternal = blocked.toBuilder().proposals(List.of(unknownProp)).build();
    stubSnapshot(List.of(blockedWithExternal));

    MessageAcceptedView warning =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_TWO)
                .content(RESUME_PROMPT)
                .action(ConversationMessageAction.AUTO)
                .build());
    assertThat(warning.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(warning.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(warning.assistantMessage().content()).contains("结果尚未核实");
    verify(tasks, never()).resume(eq(session), eq(BLOCKED_TASK_ID), eq(OP_TWO), anyLong());
  }

  @Test
  void resumeWhenAlreadyRunningReportsStatusWithoutDuplicateEnqueueOrResume() {
    TaskView running =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("持续分析日志")
            .goalRevision(1L)
            .status(TaskStatus.RUNNING.getCode())
            .currentAction("正在执行脚本")
            .build();
    stubSnapshot(List.of(running));
    modelTurn(Action.RESUME, null, RUNNING_TASK_ID, 1L, null);
    when(executionHistory.executionItems(OWNER_ID, RUNNING_TASK_ID, null))
        .thenReturn(new ExecutionItemPage(List.of(), null));

    MessageAcceptedView autoResume =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content(RESUME_PROMPT)
                .action(ConversationMessageAction.AUTO)
                .build());
    assertThat(autoResume.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(autoResume.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(autoResume.assistantMessage().content()).contains("无需重复恢复");
    assertThat(autoResume.task()).isEqualTo(running);

    MessageAcceptedView explicitResume =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_TWO)
                .content(null)
                .action(ConversationMessageAction.RESUME)
                .targetTaskId(RUNNING_TASK_ID)
                .expectedGoalRevision(1L)
                .build());
    assertThat(explicitResume.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(explicitResume.userMessage().content()).isEqualTo("继续执行");
    assertThat(explicitResume.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    verifyNoInteractions(tasks, sandboxes, materials);
  }

  @Test
  void modificationSteersRunningTaskAndAdvancesGoalRevision() {
    TaskView running =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("编写架构评审稿")
            .goalRevision(1L)
            .status(TaskStatus.RUNNING.getCode())
            .build();
    TaskView steeredV2 = running.toBuilder().goalRevision(2L).build();
    TaskView steeredV3 = running.toBuilder().goalRevision(3L).build();
    stubSnapshot(List.of(running));
    String instruction = "改刚才那份，精简第二段，做成可以带走的版本";
    var requested = List.of(new RequestedOutput(null, "md"));
    var decision =
        ConversationTurn.Decision.builder()
            .action(Action.STEER)
            .taskId(RUNNING_TASK_ID)
            .goalRevision(1L)
            .outputs(requested)
            .build();
    when(turns.respond(eq(session), eq(instruction), any(), any(), isNull()))
        .thenReturn(new ConversationTurn(decision, null, 1L));
    when(tasks.findView(OWNER_ID, RUNNING_TASK_ID)).thenReturn(Optional.of(running));
    when(tasks.steer(session, RUNNING_TASK_ID, OP_ONE, 1L, instruction, requested))
        .thenReturn(steeredV2);
    when(tasks.steer(session, RUNNING_TASK_ID, OP_TWO, 2L, "加上回滚方案", List.of()))
        .thenReturn(steeredV3);

    MessageAcceptedView autoSteer =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content(instruction)
                .action(ConversationMessageAction.AUTO)
                .build());
    assertThat(autoSteer.resolution()).isEqualTo(PostMessageResolution.TASK_STEERED.getCode());
    assertThat(autoSteer.assistantMessage()).isNull();
    assertThat(autoSteer.task().goalRevision()).isEqualTo(2L);
    assertThat(autoSteer.userMessage().linkedTaskId()).isEqualTo(RUNNING_TASK_ID);

    MessageAcceptedView explicitSteer =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_TWO)
                .content("加上回滚方案")
                .action(ConversationMessageAction.STEER)
                .targetTaskId(RUNNING_TASK_ID)
                .expectedGoalRevision(2L)
                .build());
    assertThat(explicitSteer.resolution()).isEqualTo(PostMessageResolution.TASK_STEERED.getCode());
    assertThat(explicitSteer.task().goalRevision()).isEqualTo(3L);
    verify(tasks, never()).enqueue(any());
  }

  @Test
  void modificationOnCompletedOutputCreatesVersionedLinkedTaskWithParentAndSourceRef() {
    WorkspaceOutputView output =
        publishedOutput(OUTPUT_ONE, WEEKLY_FILE, "reports/weekly.md", SHA_ONE);
    TaskView completed =
        TaskView.builder()
            .id(COMPLETED_TASK_ONE)
            .conversationId(CONVERSATION_ID)
            .goal("生成项目周报")
            .goalRevision(1L)
            .status(TaskStatus.COMPLETED.getCode())
            .workspaceOutputs(List.of(output))
            .build();
    stubSnapshot(List.of(completed));
    modelTurn(Action.REVISE, "沿用周报原版计算风险。", null, null, 1);

    OutputRef expectedRef =
        new OutputRef(COMPLETED_TASK_ONE, OUTPUT_ONE, 1, SHA_ONE, "reports/weekly.md");
    WorkRefSummary verifiedSummary =
        WorkRefSummary.builder()
            .ref(expectedRef)
            .title(WEEKLY_FILE)
            .versionLabel("v1")
            .status(WorkspaceOutputs.ROLE_OUTPUT)
            .sourceTaskId(COMPLETED_TASK_ONE)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(referenceService.verifyAndSummarize(OWNER_ID, CONVERSATION_ID, expectedRef))
        .thenReturn(verifiedSummary);
    when(workspaceOutputs.findByRef(OWNER_ID, expectedRef)).thenReturn(Optional.of(output));

    TaskView createdTask =
        TaskView.builder()
            .id(NEW_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("基于既有版本《周报.md》 v1继续修改：改刚才那份，加上风险清单")
            .goalRevision(1L)
            .status(TaskStatus.QUEUED.getCode())
            .parentTaskId(COMPLETED_TASK_ONE)
            .sourceRef(verifiedSummary)
            .build();
    when(tasks.enqueue(any(EnqueueTaskCommand.class))).thenReturn(createdTask);

    MessageAcceptedView accepted =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("改刚才那份，加上风险清单")
                .action(ConversationMessageAction.AUTO)
                .build());

    assertThat(accepted.resolution()).isEqualTo(PostMessageResolution.TASK_CREATED.getCode());
    assertThat(accepted.assistantMessage()).isNull();
    assertThat(accepted.task()).isEqualTo(createdTask);
    assertThat(accepted.userMessage().linkedTaskId()).isEqualTo(NEW_TASK_ID);

    ArgumentCaptor<EnqueueTaskCommand> enqueueCaptor =
        ArgumentCaptor.forClass(EnqueueTaskCommand.class);
    verify(tasks).enqueue(enqueueCaptor.capture());
    EnqueueTaskCommand cmd = enqueueCaptor.getValue();
    assertThat(cmd.parentTaskId()).isEqualTo(COMPLETED_TASK_ONE);
    assertThat(cmd.sourceRef()).isEqualTo(verifiedSummary);
    assertThat(cmd.triggerMessageId()).isEqualTo(accepted.userMessage().id());
    assertThat(cmd.goal()).contains(WEEKLY_FILE).contains("v1").contains("改刚才那份，加上风险清单");
    assertThat(cmd.reworkOfTaskId()).isNull();
    verify(referenceService).recordAll(OWNER_ID, CONVERSATION_ID, List.of(verifiedSummary));
  }

  @Test
  void ambiguousModificationTargetEmitsSingleClarificationWithoutMutatingTasks() {
    TaskView completedOne =
        TaskView.builder()
            .id(COMPLETED_TASK_ONE)
            .conversationId(CONVERSATION_ID)
            .goal("写年度总结")
            .goalRevision(1L)
            .status(TaskStatus.COMPLETED.getCode())
            .workspaceOutputs(
                List.of(publishedOutput("out-a", "年度总结.md", "reports/annual.md", SHA_ONE)))
            .build();
    TaskView completedTwo =
        TaskView.builder()
            .id(COMPLETED_TASK_TWO)
            .conversationId(CONVERSATION_ID)
            .goal("写季度复盘")
            .goalRevision(1L)
            .status(TaskStatus.COMPLETED.getCode())
            .workspaceOutputs(
                List.of(publishedOutput("out-b", "季度复盘.md", "reports/quarter.md", SHA_TWO)))
            .build();
    stubSnapshot(List.of(completedOne, completedTwo));
    modelTurn(Action.CLARIFY, "要修改年度总结.md还是季度复盘.md？", null, null, null);

    MessageAcceptedView clarification =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("改刚才那份，调整下小标题")
                .action(ConversationMessageAction.AUTO)
                .build());

    assertThat(clarification.resolution())
        .isEqualTo(PostMessageResolution.CLARIFICATION_NEEDED.getCode());
    assertThat(clarification.task()).isNull();
    assertThat(clarification.userMessage().linkedTaskId()).isNull();
    assertThat(clarification.assistantMessage()).isNotNull();
    assertThat(clarification.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.CLARIFICATION.getCode());
    assertThat(clarification.assistantMessage().linkedTaskId()).isNull();
    assertThat(clarification.assistantMessage().content()).contains("年度总结.md").contains("季度复盘.md");
    assertThat(clarification.assistantMessage().references()).hasSize(2);
    verifyNoInteractions(tasks, sandboxes, materials);
  }

  @Test
  void operationIdIdempotencyReplaysOriginalAcceptedResultAndRejectsMismatchedFingerprint() {
    TaskView running =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("整理会议纪要")
            .goalRevision(1L)
            .status(TaskStatus.RUNNING.getCode())
            .build();
    stubSnapshot(List.of(running));
    modelTurn(Action.STATUS, null, RUNNING_TASK_ID, null, null);
    when(executionHistory.executionItems(OWNER_ID, RUNNING_TASK_ID, null))
        .thenReturn(new ExecutionItemPage(List.of(), null));

    PostMessageCommand statusQuery =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("到哪了")
            .action(ConversationMessageAction.AUTO)
            .build();

    MessageAcceptedView first = service.postMessage(statusQuery);
    MessageAcceptedView replayed = service.postMessage(statusQuery);

    assertThat(replayed.resolution()).isEqualTo(first.resolution());
    assertThat(replayed.userMessage()).isEqualTo(first.userMessage());
    assertThat(replayed.assistantMessage()).isEqualTo(first.assistantMessage());
    assertThat(replayed.task()).isNull();
    // 首次写入 1 条用户消息 + 1 条助手消息；重放不得再写入或查询执行历史。
    verify(conversations, times(2)).appendMessage(any());
    verify(executionHistory, times(1)).executionItems(OWNER_ID, RUNNING_TASK_ID, null);

    // 同一 operationId 提交不同正文会产生不同指纹，必须按 OPERATION_CONFLICT 拒绝且零副作用。
    PostMessageCommand conflicting = statusQuery.toBuilder().content("帮我新建一篇测试文章").build();
    assertThatThrownBy(() -> service.postMessage(conflicting))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(conversations, times(2)).appendMessage(any());

    // 同样校验任务创建路径的幂等重放：再次提交同 operationId 返回原任务且不重复入队。
    PostMessageCommand createCmd =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_TWO)
            .content("撰写发布说明")
            .action(ConversationMessageAction.NEW_TASK)
            .build();
    when(tasks.enqueue(any(EnqueueTaskCommand.class)))
        .thenAnswer(
            inv -> {
              EnqueueTaskCommand cmd = inv.getArgument(0);
              linkStoredMessageToTask(cmd.triggerMessageId(), NEW_TASK_ID);
              return TaskView.builder()
                  .id(NEW_TASK_ID)
                  .conversationId(CONVERSATION_ID)
                  .goal(cmd.goal())
                  .goalRevision(1L)
                  .status(TaskStatus.QUEUED.getCode())
                  .triggerMessageId(cmd.triggerMessageId())
                  .build();
            });
    when(tasks.findView(OWNER_ID, NEW_TASK_ID))
        .thenAnswer(
            inv ->
                Optional.of(
                    TaskView.builder()
                        .id(NEW_TASK_ID)
                        .conversationId(CONVERSATION_ID)
                        .goal("撰写发布说明")
                        .goalRevision(1L)
                        .status(TaskStatus.QUEUED.getCode())
                        .triggerMessageId(storedOperations.get(OP_TWO).message().id())
                        .build()));

    MessageAcceptedView createdFirst = service.postMessage(createCmd);
    MessageAcceptedView createdReplay = service.postMessage(createCmd);
    assertThat(createdReplay.resolution()).isEqualTo(PostMessageResolution.TASK_CREATED.getCode());
    assertThat(createdReplay.task().id()).isEqualTo(createdFirst.task().id());
    assertThat(createdReplay.userMessage().id()).isEqualTo(createdFirst.userMessage().id());
    verify(tasks, times(1)).enqueue(any());
    verify(sandboxes, times(1)).validate(eq(OWNER_ID), any());
  }

  @Test
  void contextualQuestionCanFinishInOneTurnWithoutSchedulingWork() {
    TaskView past =
        TaskView.builder()
            .id(COMPLETED_TASK_ONE)
            .conversationId(CONVERSATION_ID)
            .goal("做一份报告")
            .goalRevision(1L)
            .status(TaskStatus.COMPLETED.getCode())
            .build();
    stubSnapshot(List.of(past));
    modelTurn(Action.ANSWER, "表格第二列的单位是元。", null, null, null);
    PostMessageCommand req =
        PostMessageCommand.builder()
            .operationId(OP_ONE)
            .conversationId(CONVERSATION_ID)
            .content("第二列的单位是什么？")
            .build();
    var result = service.postMessage(req);
    assertThat(result.assistantMessage().kind()).isEqualTo("answer");
    assertThat(service.postMessage(req).assistantMessage().id())
        .isEqualTo(result.assistantMessage().id());
    verify(turns, times(1)).respond(eq(session), anyString(), any(), any(), isNull());
    verifyNoInteractions(tasks, sandboxes, materials);
  }

  @Test
  void modelCannotSteerAnUnknownOrSupersededTask() {
    TaskView active =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .goal("整理资料")
            .goalRevision(2L)
            .status(TaskStatus.RUNNING.getCode())
            .build();
    stubSnapshot(List.of(active));
    var req =
        PostMessageCommand.builder()
            .operationId(OP_ONE)
            .conversationId(CONVERSATION_ID)
            .content("从清单中略掉最后一份")
            .build();
    modelTurn(Action.STEER, null, RUNNING_TASK_ID, 1L, null);
    assertThatThrownBy(() -> service.postMessage(req)).isInstanceOf(BusinessException.class);
    modelTurn(Action.STEER, null, BLOCKED_TASK_ID, 2L, null);
    assertThatThrownBy(() -> service.postMessage(req)).isInstanceOf(BusinessException.class);
    verifyNoInteractions(tasks, sandboxes, materials);
  }

  private void wireConversationStoreMemory() {
    when(conversations.findMessageByOperationWithFingerprint(
            eq(OWNER_ID), eq(CONVERSATION_ID), anyString(), anyString()))
        .thenAnswer(
            inv -> {
              String opId = inv.getArgument(2);
              String fingerprint = inv.getArgument(3);
              StoredOperation existing = storedOperations.get(opId);
              if (existing == null) {
                return Optional.empty();
              }
              if (!Objects.equals(existing.fingerprint(), fingerprint)) {
                throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
              }
              return Optional.of(existing.message());
            });
    when(conversations.appendMessage(any(ConversationMessageCommand.class)))
        .thenAnswer(
            inv -> {
              ConversationMessageCommand cmd = inv.getArgument(0);
              String id =
                  cmd.id() == null || cmd.id().isBlank() ? UUID.randomUUID().toString() : cmd.id();
              ConversationMessageView view =
                  ConversationMessageView.builder()
                      .id(id)
                      .conversationId(cmd.conversationId())
                      .role(cmd.role().getCode())
                      .kind(cmd.kind().getCode())
                      .content(cmd.content())
                      .action(cmd.action() == null ? null : cmd.action().getCode())
                      .linkedTaskId(cmd.linkedTaskId())
                      .targetTaskId(cmd.targetTaskId())
                      .targetGoalRevision(cmd.targetGoalRevision())
                      .references(cmd.references())
                      .createdAt(Instant.EPOCH)
                      .build();
              storedMessages.add(view);
              if (cmd.operationId() != null) {
                storedOperations.put(
                    cmd.operationId(), new StoredOperation(view, cmd.requestFingerprint()));
              }
              sequence.incrementAndGet();
              return view;
            });
    when(conversations.messages(OWNER_ID, CONVERSATION_ID))
        .thenAnswer(inv -> List.copyOf(storedMessages));
    when(conversations.currentSequence(OWNER_ID, CONVERSATION_ID))
        .thenAnswer(inv -> sequence.get());
  }

  private void linkStoredMessageToTask(String messageId, String taskId) {
    for (int i = 0; i < storedMessages.size(); i++) {
      ConversationMessageView current = storedMessages.get(i);
      if (current.id().equals(messageId)) {
        ConversationMessageView updated = current.toBuilder().linkedTaskId(taskId).build();
        storedMessages.set(i, updated);
        for (Map.Entry<String, StoredOperation> entry : storedOperations.entrySet()) {
          if (entry.getValue().message().id().equals(messageId)) {
            entry.setValue(new StoredOperation(updated, entry.getValue().fingerprint()));
          }
        }
        return;
      }
    }
  }

  private void stubSnapshot(List<TaskView> taskViews) {
    ConversationView conversation =
        ConversationView.builder()
            .id(CONVERSATION_ID)
            .title("测试会话")
            .sequence(sequence.get())
            .createdAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .attention(List.of())
            .build();
    ConversationSnapshot snapshot =
        new ConversationSnapshot(
            conversation, List.copyOf(storedMessages), taskViews, List.of(), sequence.get());
    when(conversations.snapshot(OWNER_ID, CONVERSATION_ID)).thenReturn(snapshot);
  }

  private static WorkspaceOutputView publishedOutput(
      String id, String fileName, String relativePath, String sha256) {
    return WorkspaceOutputView.builder()
        .id(id)
        .relativePath(relativePath)
        .workspacePath("/workspace/" + relativePath)
        .fileName(fileName)
        .role(WorkspaceOutputs.ROLE_OUTPUT)
        .contentType("text/markdown")
        .size(128L)
        .sha256(sha256)
        .assetId("00000000-0000-0000-0000-000000000423")
        .sourceKind(WorkspaceOutputs.SOURCE_EXPLICIT)
        .version(1)
        .createdAt(Instant.EPOCH)
        .updatedAt(Instant.EPOCH)
        .build();
  }

  private static TransactionTemplate immediateTransactions() {
    return new TransactionTemplate() {
      @Override
      public <T> T execute(TransactionCallback<T> action) {
        return action.doInTransaction(new SimpleTransactionStatus());
      }
    };
  }

  /**
   * 内存存储的操作幂等记录。
   *
   * @param message 已持久化的用户消息视图
   * @param fingerprint 规范化请求指纹
   */
  private record StoredOperation(ConversationMessageView message, String fingerprint) {}
}
