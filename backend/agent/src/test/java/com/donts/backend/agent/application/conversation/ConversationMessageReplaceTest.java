package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.PostMessageResolution;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.TaskReplacePort;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.memory.port.MemoryReviewSubmissions;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Instant;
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

class ConversationMessageReplaceTest {
  private static final String OWNER_ID = "owner-1";
  private static final String SESSION_DIGEST = "digest-1";
  private static final String CONVERSATION_ID = "00000000-0000-0000-0000-000000000401";
  private static final String OLD_TASK_ID = "00000000-0000-0000-0000-000000000413";
  private static final String OP_ONE = "00000000-0000-0000-0000-000000000501";

  private ExecutionIdentity identity;
  private ConversationStore conversations;
  private TaskStore tasks;
  private TaskReplacePort taskReplace;
  private ConversationStatusResponder statusResponder;
  private ConversationReferences referenceService;
  private KnowledgeMaterials materials;
  private SandboxAdmissions sandboxes;
  private WorkspaceOutputs workspaceOutputs;
  private MemoryReviewSubmissions reviews;
  private ConversationMessageRouter router;
  private ConversationMessageService service;

  private final Map<String, ConversationMessageView> messagesByOperation = new LinkedHashMap<>();
  private final Map<String, String> fingerprintByOperation = new LinkedHashMap<>();
  private final Map<String, TaskView> tasksById = new LinkedHashMap<>();
  private final Map<String, String> supersededByReplacement = new LinkedHashMap<>();
  private final AtomicLong sequence = new AtomicLong(10L);

  @BeforeEach
  void setUp() {
    identity = mock(ExecutionIdentity.class);
    conversations = mock(ConversationStore.class);
    tasks = mock(TaskStore.class);
    taskReplace = mock(TaskReplacePort.class);
    statusResponder = mock(ConversationStatusResponder.class);
    referenceService = mock(ConversationReferences.class);
    materials = mock(KnowledgeMaterials.class);
    sandboxes = mock(SandboxAdmissions.class);
    workspaceOutputs = mock(WorkspaceOutputs.class);
    reviews = mock(MemoryReviewSubmissions.class);
    router = new ConversationMessageRouter(conversations, referenceService);

    TransactionTemplate transactions =
        new TransactionTemplate() {
          @Override
          public <T> T execute(TransactionCallback<T> action) {
            return action.doInTransaction(new SimpleTransactionStatus());
          }
        };

    when(identity.capture()).thenReturn(new SessionReference(OWNER_ID, SESSION_DIGEST));
    when(conversations.currentSequence(OWNER_ID, CONVERSATION_ID))
        .thenAnswer(inv -> sequence.get());
    when(conversations.messages(OWNER_ID, CONVERSATION_ID))
        .thenAnswer(inv -> List.copyOf(messagesByOperation.values()));
    when(conversations.findMessageByOperationWithFingerprint(
            eq(OWNER_ID), eq(CONVERSATION_ID), any(), any()))
        .thenAnswer(
            inv -> {
              String op = inv.getArgument(2);
              String fp = inv.getArgument(3);
              ConversationMessageView existing = messagesByOperation.get(op);
              if (existing == null) {
                return Optional.empty();
              }
              if (!Objects.equals(fingerprintByOperation.get(op), fp)) {
                throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
              }
              return Optional.of(existing);
            });
    when(conversations.appendMessage(any()))
        .thenAnswer(
            inv -> {
              ConversationMessageCommand cmd = inv.getArgument(0);
              String id = cmd.id() == null ? UUID.randomUUID().toString() : cmd.id();
              ConversationMessageView view =
                  ConversationMessageView.builder()
                      .id(id)
                      .conversationId(cmd.conversationId())
                      .role(cmd.role().getCode())
                      .kind(cmd.kind().getCode())
                      .content(cmd.content())
                      .action(cmd.action() == null ? null : cmd.action().getCode())
                      .targetTaskId(cmd.targetTaskId())
                      .targetGoalRevision(cmd.targetGoalRevision())
                      .linkedTaskId(cmd.linkedTaskId())
                      .references(cmd.references())
                      .sentReferences(cmd.sentReferences())
                      .createdAt(Instant.EPOCH)
                      .build();
              if (cmd.operationId() != null) {
                messagesByOperation.put(cmd.operationId(), view);
                fingerprintByOperation.put(cmd.operationId(), cmd.requestFingerprint());
              }
              sequence.incrementAndGet();
              return view;
            });
    when(tasks.enqueue(any()))
        .thenAnswer(
            inv -> {
              EnqueueTaskCommand cmd = inv.getArgument(0);
              String taskId = cmd.taskId() != null ? cmd.taskId() : UUID.randomUUID().toString();
              TaskView created =
                  TaskView.builder()
                      .id(taskId)
                      .conversationId(cmd.conversationId())
                      .goal(cmd.goal())
                      .goalRevision(1L)
                      .status("queued")
                      .triggerMessageId(cmd.triggerMessageId())
                      .createdAt(Instant.EPOCH)
                      .updatedAt(Instant.EPOCH)
                      .build();
              tasksById.put(taskId, created);
              ConversationMessageView msg = messagesByOperation.get(cmd.operationId());
              if (msg != null) {
                messagesByOperation.put(
                    cmd.operationId(), msg.toBuilder().linkedTaskId(taskId).build());
              }
              sequence.incrementAndGet();
              return created;
            });
    when(tasks.findView(eq(OWNER_ID), any()))
        .thenAnswer(inv -> Optional.ofNullable(tasksById.get(inv.getArgument(1))));
    when(taskReplace.findSupersededTaskId(eq(OWNER_ID), any()))
        .thenAnswer(inv -> Optional.ofNullable(supersededByReplacement.get(inv.getArgument(1))));

    service =
        new ConversationMessageService(
            identity,
            conversations,
            tasks,
            statusResponder,
            referenceService,
            materials,
            sandboxes,
            workspaceOutputs,
            transactions,
            router,
            reviews,
            taskReplace);
  }

  @Test
  void rejectsIncompleteReplacePairInvalidRevisionOrIncompatibleActionsAndWorkflow() {
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .replaceTaskId(OLD_TASK_ID)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .replaceTaskRevision(1L)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(0L)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .action(ConversationMessageAction.STEER)
            .targetTaskId(OLD_TASK_ID)
            .expectedGoalRevision(1L)
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .action(ConversationMessageAction.RESUME)
            .targetTaskId(OLD_TASK_ID)
            .expectedGoalRevision(1L)
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .action(ConversationMessageAction.STATUS_QUERY)
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .build());
    assertInvalidInput(
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的问题")
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .workflow(
                DocumentWorkflowInput.builder()
                    .type(DocumentWorkflowInput.ORGANIZE_CAPTURE)
                    .captureId("00000000-0000-0000-0000-000000000999")
                    .captureRevision(1L)
                    .sourceMode("auto")
                    .build())
            .build());
  }

  @Test
  void forcesNewTaskRoutingEvenWhenEditedContentLooksLikeStatusQueryOrResume() {
    PostMessageCommand statusLike =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("进度怎么样了")
            .action(ConversationMessageAction.AUTO)
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .build();

    ConversationMessageRequest normalized = ConversationMessageRequest.normalize(statusLike);
    ConversationMessageRoute route =
        router.route(new SessionReference(OWNER_ID, SESSION_DIGEST), normalized);

    assertThat(route.plan()).isInstanceOf(ConversationMessageRoute.Plan.NewTask.class);
    verifyNoInteractions(statusResponder);
  }

  @Test
  void replacesLatestTaskAndReturnsTaskReplacedWithSupersededTaskId() {
    PostMessageCommand cmd =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("进度怎么样了，请按新口径重新分析")
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(2L)
            .build();

    MessageAcceptedView accepted = service.postMessage(cmd);

    assertThat(accepted.resolution()).isEqualTo(PostMessageResolution.TASK_REPLACED.getCode());
    assertThat(accepted.supersededTaskId()).isEqualTo(OLD_TASK_ID);
    assertThat(accepted.task()).isNotNull();
    assertThat(accepted.assistantMessage()).isNull();

    ArgumentCaptor<String> newTaskIdCaptor = ArgumentCaptor.captor();
    verify(taskReplace)
        .prepareAndSupersede(
            eq(OWNER_ID),
            eq(CONVERSATION_ID),
            eq(OLD_TASK_ID),
            eq(2L),
            newTaskIdCaptor.capture(),
            eq("进度怎么样了，请按新口径重新分析"));
    assertThat(newTaskIdCaptor.getValue()).isEqualTo(accepted.task().id());
  }

  @Test
  void idempotentReplayRestoresTaskReplacedAndRejectsFingerprintMismatch() {
    PostMessageCommand cmd =
        PostMessageCommand.builder()
            .conversationId(CONVERSATION_ID)
            .operationId(OP_ONE)
            .content("修改后的提问")
            .replaceTaskId(OLD_TASK_ID)
            .replaceTaskRevision(1L)
            .build();

    MessageAcceptedView first = service.postMessage(cmd);
    supersededByReplacement.put(first.task().id(), OLD_TASK_ID);

    MessageAcceptedView replay = service.postMessage(cmd);
    assertThat(replay.resolution()).isEqualTo(PostMessageResolution.TASK_REPLACED.getCode());
    assertThat(replay.supersededTaskId()).isEqualTo(OLD_TASK_ID);
    assertThat(replay.task().id()).isEqualTo(first.task().id());
    assertThat(replay.userMessage().id()).isEqualTo(first.userMessage().id());

    PostMessageCommand changedRevision = cmd.toBuilder().replaceTaskRevision(2L).build();
    assertThatThrownBy(() -> service.postMessage(changedRevision))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));

    PostMessageCommand withoutReplace =
        cmd.toBuilder().replaceTaskId(null).replaceTaskRevision(null).build();
    assertThatThrownBy(() -> service.postMessage(withoutReplace))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
  }

  private void assertInvalidInput(PostMessageCommand command) {
    assertThatThrownBy(() -> service.postMessage(command))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }
}
