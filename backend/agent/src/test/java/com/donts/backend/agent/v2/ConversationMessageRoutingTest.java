package com.donts.backend.agent.v2;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.inOrder;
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
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.TaskReplacePort;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.memory.port.MemoryReviewSubmissions;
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
import org.mockito.InOrder;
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

  /** 测试产物哈希一。 */
  private static final String SHA_ONE = "1".repeat(64);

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
        new ConversationMessageRouter(conversations, referenceService);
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
            mock(MemoryReviewSubmissions.class),
            mock(TaskReplacePort.class));
  }

  @Test
  void explicitStatusQueryReturnsStandaloneStatusReplyWithZeroSideEffects() {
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

    MessageAcceptedView targetedReply =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("刚才那个任务进行得怎么样了？")
                .action(ConversationMessageAction.STATUS_QUERY)
                .targetTaskId(RUNNING_TASK_ID)
                .build());

    assertThat(targetedReply.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(targetedReply.task()).isNull();
    assertThat(targetedReply.userMessage().linkedTaskId()).isNull();
    assertThat(targetedReply.assistantMessage()).isNotNull();
    assertThat(targetedReply.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(targetedReply.assistantMessage().linkedTaskId()).isNull();
    assertThat(targetedReply.assistantMessage().content())
        .contains("整理季度运营复盘")
        .contains("正在汇总关键指标")
        .contains("search_knowledge")
        .contains("初稿报告")
        .contains("最终结论");
    assertThat(targetedReply.assistantMessage().references())
        .contains(new TaskRef(RUNNING_TASK_ID, 1L), outRef);

    MessageAcceptedView defaultTextReply =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_TWO)
                .content(null)
                .action(ConversationMessageAction.STATUS_QUERY)
                .build());
    assertThat(defaultTextReply.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(defaultTextReply.task()).isNull();
    assertThat(defaultTextReply.userMessage().content()).isEqualTo("查询当前进展");
    assertThat(defaultTextReply.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());

    verifyNoInteractions(tasks, sandboxes, materials);
  }

  @Test
  void autoPlainMessageDirectlyEnqueuesTaskForStreamingExecution() {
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

    MessageAcceptedView accepted =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("请帮我分析一下 Q4 用户留存变化")
                .action(ConversationMessageAction.AUTO)
                .expectedSelectionRevision(3L)
                .build());

    assertThat(accepted.resolution()).isEqualTo(PostMessageResolution.TASK_CREATED.getCode());
    assertThat(accepted.assistantMessage()).isNull();
    assertThat(accepted.task()).isNotNull();
    assertThat(accepted.task().id()).isEqualTo(NEW_TASK_ID);
    assertThat(accepted.userMessage().linkedTaskId()).isEqualTo(NEW_TASK_ID);

    ArgumentCaptor<EnqueueTaskCommand> captor = ArgumentCaptor.forClass(EnqueueTaskCommand.class);
    verify(tasks).enqueue(captor.capture());
    assertThat(captor.getValue().goal()).isEqualTo("请帮我分析一下 Q4 用户留存变化");
    assertThat(captor.getValue().expectedSelectionRevision()).isEqualTo(3L);
    verify(conversations, never()).snapshot(anyString(), anyString());
  }

  @Test
  void explicitResumeResumesBlockedTaskAndProtectsUnresolvedExternalAction() {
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
    when(tasks.findView(OWNER_ID, BLOCKED_TASK_ID)).thenReturn(Optional.of(blocked));
    when(tasks.resume(session, BLOCKED_TASK_ID, OP_ONE, 2L)).thenReturn(resumed);

    PostMessageCommand resume =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content(null)
            .action(ConversationMessageAction.RESUME)
            .targetTaskId(BLOCKED_TASK_ID)
            .expectedGoalRevision(2L)
            .build();
    MessageAcceptedView accepted = service.postMessage(resume);

    assertThat(accepted.resolution()).isEqualTo(PostMessageResolution.TASK_RESUMED.getCode());
    assertThat(accepted.assistantMessage()).isNull();
    assertThat(accepted.task()).isEqualTo(resumed);
    assertThat(accepted.userMessage().linkedTaskId()).isEqualTo(BLOCKED_TASK_ID);
    assertThat(accepted.userMessage().content()).isEqualTo("继续执行");
    when(tasks.findView(OWNER_ID, BLOCKED_TASK_ID)).thenReturn(Optional.of(resumed));
    assertThat(service.postMessage(resume)).isEqualTo(accepted);
    verify(tasks).resume(session, BLOCKED_TASK_ID, OP_ONE, 2L);
    verify(tasks, never()).enqueue(any());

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

    PostMessageCommand repeatResume =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_TWO)
            .content("继续")
            .action(ConversationMessageAction.RESUME)
            .targetTaskId(BLOCKED_TASK_ID)
            .expectedGoalRevision(2L)
            .build();
    MessageAcceptedView warning = service.postMessage(repeatResume);
    assertThat(warning.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(warning.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(warning.assistantMessage().content()).contains("结果尚未核实");
    assertThat(warning.userMessage().linkedTaskId()).isNull();
    assertThat(warning.userMessage().targetTaskId()).isEqualTo(BLOCKED_TASK_ID);
    assertThat(warning.task()).isEqualTo(blockedWithExternal);
    when(tasks.findView(OWNER_ID, BLOCKED_TASK_ID)).thenReturn(Optional.of(blockedWithExternal));
    assertThat(service.postMessage(repeatResume)).isEqualTo(warning);
    verify(tasks, never()).resume(eq(session), eq(BLOCKED_TASK_ID), eq(OP_TWO), anyLong());
    verify(conversations, times(3)).appendMessage(any());
  }

  @Test
  void explicitResumeWhenAlreadyRunningReportsStatusWithoutDuplicateEnqueueOrResume() {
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
    when(executionHistory.executionItems(OWNER_ID, RUNNING_TASK_ID, null))
        .thenReturn(new ExecutionItemPage(List.of(), null));

    PostMessageCommand resume =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content(null)
            .action(ConversationMessageAction.RESUME)
            .targetTaskId(RUNNING_TASK_ID)
            .expectedGoalRevision(1L)
            .build();
    MessageAcceptedView explicitResume = service.postMessage(resume);
    assertThat(explicitResume.resolution()).isEqualTo(PostMessageResolution.REPLIED.getCode());
    assertThat(explicitResume.userMessage().content()).isEqualTo("继续执行");
    assertThat(explicitResume.assistantMessage().kind())
        .isEqualTo(ConversationMessageKind.STATUS_REPLY.getCode());
    assertThat(explicitResume.assistantMessage().content()).contains("无需重复恢复");
    assertThat(explicitResume.task()).isEqualTo(running);
    verifyNoInteractions(tasks, sandboxes, materials);
    when(tasks.findView(OWNER_ID, RUNNING_TASK_ID)).thenReturn(Optional.of(running));
    assertThat(service.postMessage(resume)).isEqualTo(explicitResume);
    verify(conversations, times(2)).appendMessage(any());
  }

  @Test
  void explicitSteerSteersRunningTaskAndAdvancesGoalRevision() {
    TaskView running =
        TaskView.builder()
            .id(RUNNING_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("编写架构评审稿")
            .goalRevision(1L)
            .status(TaskStatus.RUNNING.getCode())
            .build();
    TaskView steeredV2 = running.toBuilder().goalRevision(2L).build();
    when(tasks.findView(OWNER_ID, RUNNING_TASK_ID)).thenReturn(Optional.of(running));
    when(tasks.steer(session, RUNNING_TASK_ID, OP_ONE, 1L, "加上回滚方案", List.of()))
        .thenReturn(steeredV2);

    PostMessageCommand steer =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("加上回滚方案")
            .action(ConversationMessageAction.STEER)
            .targetTaskId(RUNNING_TASK_ID)
            .expectedGoalRevision(1L)
            .build();
    MessageAcceptedView explicitSteer = service.postMessage(steer);
    assertThat(explicitSteer.resolution()).isEqualTo(PostMessageResolution.TASK_STEERED.getCode());
    assertThat(explicitSteer.assistantMessage()).isNull();
    assertThat(explicitSteer.task().goalRevision()).isEqualTo(2L);
    assertThat(explicitSteer.userMessage().linkedTaskId()).isEqualTo(RUNNING_TASK_ID);
    when(tasks.findView(OWNER_ID, RUNNING_TASK_ID)).thenReturn(Optional.of(steeredV2));
    assertThat(service.postMessage(steer)).isEqualTo(explicitSteer);
    verify(tasks).steer(session, RUNNING_TASK_ID, OP_ONE, 1L, "加上回滚方案", List.of());
    verify(tasks, never()).enqueue(any());
  }

  @Test
  void modificationWithTargetRefCreatesVersionedLinkedTaskWithParentAndRework() {
    WorkspaceOutputView output =
        publishedOutput(OUTPUT_ONE, WEEKLY_FILE, "reports/weekly.md", SHA_ONE);
    OutputRef targetRef =
        new OutputRef(COMPLETED_TASK_ONE, OUTPUT_ONE, 1, SHA_ONE, "reports/weekly.md");
    WorkRefSummary verifiedSummary =
        WorkRefSummary.builder()
            .ref(targetRef)
            .title(WEEKLY_FILE)
            .versionLabel("v1")
            .status(WorkspaceOutputs.ROLE_OUTPUT)
            .sourceTaskId(COMPLETED_TASK_ONE)
            .goalRevision(1L)
            .touchedAt(Instant.EPOCH)
            .build();
    when(referenceService.verifyAndSummarize(OWNER_ID, CONVERSATION_ID, targetRef))
        .thenReturn(verifiedSummary);
    when(workspaceOutputs.findByRef(OWNER_ID, targetRef)).thenReturn(Optional.of(output));

    TaskView createdTask =
        TaskView.builder()
            .id(NEW_TASK_ID)
            .conversationId(CONVERSATION_ID)
            .goal("基于既有版本《周报.md》 v1继续修改：加上风险清单")
            .goalRevision(1L)
            .status(TaskStatus.QUEUED.getCode())
            .parentTaskId(COMPLETED_TASK_ONE)
            .sourceRef(verifiedSummary)
            .reworkOfTaskId(COMPLETED_TASK_ONE)
            .build();
    when(tasks.enqueue(any(EnqueueTaskCommand.class))).thenReturn(createdTask);

    MessageAcceptedView accepted =
        service.postMessage(
            PostMessageCommand.builder()
                .conversationId(CONVERSATION_ID)
                .operationId(OP_ONE)
                .content("加上风险清单")
                .action(ConversationMessageAction.AUTO)
                .targetRef(targetRef)
                .rework(true)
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
    assertThat(cmd.goal()).contains(WEEKLY_FILE).contains("v1").contains("加上风险清单");
    assertThat(cmd.reworkOfTaskId()).isEqualTo(COMPLETED_TASK_ONE);
    verify(referenceService).recordAll(OWNER_ID, CONVERSATION_ID, List.of(verifiedSummary));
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
    when(executionHistory.executionItems(OWNER_ID, RUNNING_TASK_ID, null))
        .thenReturn(new ExecutionItemPage(List.of(), null));

    PostMessageCommand statusQuery =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("到哪了")
            .action(ConversationMessageAction.STATUS_QUERY)
            .build();

    MessageAcceptedView first = service.postMessage(statusQuery);
    MessageAcceptedView replayed = service.postMessage(statusQuery);

    assertThat(replayed.resolution()).isEqualTo(first.resolution());
    assertThat(replayed.userMessage()).isEqualTo(first.userMessage());
    assertThat(replayed.assistantMessage()).isEqualTo(first.assistantMessage());
    assertThat(replayed.task()).isNull();
    verify(conversations, times(2)).appendMessage(any());
    verify(executionHistory, times(1)).executionItems(OWNER_ID, RUNNING_TASK_ID, null);

    PostMessageCommand conflicting = statusQuery.toBuilder().content("帮我新建一篇测试文章").build();
    assertThatThrownBy(() -> service.postMessage(conflicting))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(conversations, times(2)).appendMessage(any());

    PostMessageCommand createCmd =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_TWO)
            .content("撰写发布说明")
            .action(ConversationMessageAction.AUTO)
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

    // 模拟另一个实例在本次事务外准备期间完成了同一操作。
    StoredOperation winner = storedOperations.get(OP_TWO);
    when(conversations.findMessageByOperationWithFingerprint(
            OWNER_ID, CONVERSATION_ID, OP_TWO, winner.fingerprint()))
        .thenReturn(Optional.empty(), Optional.of(winner.message()));
    clearInvocations(conversations, sandboxes, tasks);
    assertThat(service.postMessage(createCmd)).isEqualTo(createdReplay);
    InOrder order = inOrder(conversations, sandboxes);
    order
        .verify(conversations)
        .findMessageByOperationWithFingerprint(
            OWNER_ID, CONVERSATION_ID, OP_TWO, winner.fingerprint());
    order.verify(sandboxes).validate(eq(OWNER_ID), any());
    order.verify(conversations).lockForMessage(OWNER_ID, CONVERSATION_ID);
    order
        .verify(conversations)
        .findMessageByOperationWithFingerprint(
            OWNER_ID, CONVERSATION_ID, OP_TWO, winner.fingerprint());
    verify(tasks, never()).enqueue(any());
    verify(conversations, never()).appendMessage(any());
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
