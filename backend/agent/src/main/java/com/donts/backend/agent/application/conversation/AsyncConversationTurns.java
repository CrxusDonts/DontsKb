package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnBinding;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** 异步自然语言消息受理和持久租约处理。 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AsyncConversationTurns {
  /** 异步轮次等待状态。 */
  private static final String QUEUED = "queued";

  /** 可信会话身份。 */
  private final ExecutionIdentity identity;

  /** 会话消息持久化。 */
  private final ConversationStore conversations;

  /** 首轮持久队列。 */
  private final ConversationTurnQueue queue;

  /** 模型选择与准入。 */
  private final SessionModelAdmission models;

  /** 首轮路由。 */
  private final ConversationMessageRouter router;

  /** 消息和任务事务。 */
  private final ConversationMessageService messages;

  /** 事务边界。 */
  private final TransactionTemplate transactions;

  /** 非自然消息返回空，调用方继续使用同步入口。 */
  public Optional<MessageAcceptedView> accept(PostMessageCommand command) {
    ConversationMessageRequest req = ConversationMessageRequest.normalize(command);
    if (!ConversationMessageRouter.requiresConversationTurn(req)) {
      return Optional.empty();
    }
    SessionReference session = identity.capture();
    return Optional.ofNullable(
        transactions.execute(
            status -> {
              conversations.lockForMessage(session.ownerId(), req.conversationId());
              if (!identity.isActive(session)) {
                throw new BusinessException(ErrorCode.UNAUTHENTICATED);
              }
              Optional<ConversationMessageView> previous =
                  conversations.findMessageByOperationWithFingerprint(
                      session.ownerId(),
                      req.conversationId(),
                      req.operationId(),
                      req.fingerprint());
              if (previous.isPresent()) {
                Optional<ConversationTurnJob> job =
                    queue.find(session.ownerId(), req.conversationId(), req.operationId());
                if (job.isPresent()
                    && (QUEUED.equals(job.get().status())
                        || "running".equals(job.get().status()))) {
                  return messages.queued(session.ownerId(), req.conversationId(), previous.get());
                }
                return messages.replay(session.ownerId(), req.conversationId(), previous.get());
              }
              models.requireSelectionRevision(
                  session.ownerId(), req.conversationId(), req.expectedSelectionRevision());
              models.admitForSession(session, req.conversationId());
              ConversationModelSelection selected =
                  models.getForSession(session, req.conversationId());
              if (selected == null) {
                throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
              }
              ConversationMessageCommand insert =
                  ConversationMessageCommand.builder()
                      .ownerId(session.ownerId())
                      .conversationId(req.conversationId())
                      .operationId(req.operationId())
                      .role(ConversationMessageRole.USER)
                      .turnStatus(QUEUED)
                      .kind(ConversationMessageKind.USER_INPUT)
                      .action(ConversationMessageAction.AUTO)
                      .content(req.content())
                      .requestFingerprint(req.fingerprint())
                      .build();
              ConversationMessageView user = conversations.appendMessage(insert);
              long sequence =
                  conversations.currentSequence(session.ownerId(), req.conversationId());
              ConversationTurnJob job =
                  ConversationTurnJob.builder()
                      .id(UUID.randomUUID().toString())
                      .ownerId(session.ownerId())
                      .conversationId(req.conversationId())
                      .messageId(user.id())
                      .operationId(req.operationId())
                      .requestFingerprint(req.fingerprint())
                      .sessionDigest(session.digest())
                      .content(req.content())
                      .originalSelectionRevision(req.expectedSelectionRevision())
                      .selectionRevision(selected.revision())
                      .bindingJson(
                          JsonUtils.toJson(
                              new ConversationTurnBinding(
                                  selected.selection(),
                                  models.initialOptions(session.ownerId(), req.conversationId()),
                                  selected.revision())))
                      .sequence(sequence)
                      .status(QUEUED)
                      .build();
              queue.insert(job);
              return messages.queued(session.ownerId(), req.conversationId(), user);
            }));
  }

  /** 路由在事务外进行，提交时持有租约并复验会话和模型修订。 */
  public void process(ConversationTurnJob job) {
    SessionReference session = new SessionReference(job.ownerId(), job.sessionDigest());
    try {
      Boolean leaseActive = transactions.execute(status -> queue.lockValid(job));
      if (!Boolean.TRUE.equals(leaseActive)) {
        return;
      }
      if (!identity.isActive(session)) {
        throw new BusinessException(ErrorCode.UNAUTHENTICATED);
      }
      PostMessageCommand command =
          PostMessageCommand.builder()
              .conversationId(job.conversationId())
              .operationId(job.operationId())
              .content(job.content())
              .action(ConversationMessageAction.AUTO)
              .expectedSelectionRevision(job.originalSelectionRevision())
              .build();
      ConversationMessageRequest req = ConversationMessageRequest.normalize(command);
      if (!job.requestFingerprint().equals(req.fingerprint())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      req =
          req.withExpectedSelectionRevision(job.selectionRevision())
              .withPendingMessageId(job.messageId())
              .withTurnBinding(JsonUtils.fromJson(job.bindingJson(), ConversationTurnBinding.class))
              .withPendingSequence(job.sequence());
      ConversationMessageRoute route = router.route(session, req);
      transactions.executeWithoutResult(
          status -> {
            if (!queue.lockValid(job)) {
              throw new IllegalStateException("Conversation turn lease lost");
            }
            conversations.lockForMessage(job.ownerId(), job.conversationId());
            if (!identity.isActive(session)) {
              throw new BusinessException(ErrorCode.UNAUTHENTICATED);
            }
            models.boundModelForSession(
                session, job.conversationId(), route.request().turnBinding().selection());
            messages.commitRoute(session, route);
            queue.finish(job, true);
          });
    } catch (RuntimeException failure) {
      if (Thread.currentThread().isInterrupted()) {
        return;
      }
      String code =
          failure instanceof BusinessException business ? business.getCode().getCode() : null;
      log.warn(
          "会话首轮处理失败：operationId={}, error={}, code={}",
          job.operationId(),
          failure.getClass().getSimpleName(),
          code);
      transactions.executeWithoutResult(
          status -> {
            if (queue.lockValid(job)) {
              messages.failQueued(job, failureMessage(failure));
              queue.finish(job, false);
            }
          });
    }
  }

  private static String failureMessage(RuntimeException failure) {
    if (failure instanceof BusinessException business) {
      if (business.getCode() == ErrorCode.UNAUTHENTICATED) {
        return "这条消息处理失败：会话已失效，请重新登录后发送。";
      }
      if (business.getCode() == ErrorCode.AGENT_MODEL_UNAVAILABLE
          || business.getCode() == ErrorCode.REVISION_CONFLICT) {
        return "这条消息处理失败：受理时的模型已停用或更改，请检查模型后重新发送。";
      }
    }
    return "这条消息处理失败，请重试或重新发送。";
  }
}
