package com.donts.backend.agent.application.schedule;

import com.donts.backend.agent.application.conversation.dto.*;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.schedule.dto.AgentSchedule;
import com.donts.backend.agent.application.schedule.dto.DueSchedule;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/** 每个时刻的消息、普通任务、去重回执与计划推进共用一次数据库提交。 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ScheduleDispatch {
  /** 有界领取，避免一批积压耗尽数据库连接和轮询线程。 */
  private static final int BATCH_SIZE = 16;

  /** 每项独立的原子投递事务。 */
  private final TransactionTemplate transactions;

  /** 计划领取与去重。 */
  private final ScheduleStore store;

  /** 重新核验计划绑定的设备会话。 */
  private final ExecutionIdentity identity;

  /** 生成能在原会话查看的触发消息。 */
  private final ConversationStore conversations;

  /** 普通任务的唯一准入入口。 */
  private final TaskStore tasks;

  public void poll() {
    for (int i = 0; i < BATCH_SIZE; i++) {
      AtomicReference<DueSchedule> claimed = new AtomicReference<>();
      try {
        Boolean found =
            transactions.execute(
                status -> {
                  DueSchedule due = store.claimDue();
                  if (due == null) {
                    return false;
                  }
                  claimed.set(due);
                  fire(due);
                  return true;
                });
        if (!Boolean.TRUE.equals(found)) {
          return;
        }
      } catch (RuntimeException failure) {
        DueSchedule due = claimed.get();
        if (due == null) {
          throw failure;
        }
        // 领取事务已经回滚。单独延后失败计划，给仍可领取的其他会话让路。
        store.defer(due.id(), due.version());
        log.warn("Agent 定时计划暂缓投递，类别：{}", failure.getClass().getSimpleName());
      }
    }
  }

  private void fire(DueSchedule due) {
    AgentSchedule schedule = store.get(due.ownerId(), due.conversationId(), due.id());
    if (schedule.version() != due.version() || !"active".equals(schedule.status())) {
      return;
    }
    SessionReference session = new SessionReference(due.ownerId(), due.sessionDigest());
    AgentSchedule.AgentScheduleBuilder next = schedule.toBuilder().version(schedule.version() + 1);
    String pauseReason = pauseReason(session, due.conversationId());
    if (pauseReason != null) {
      AgentSchedule paused = next.status("paused").pauseReason(pauseReason).nextRunAt(null).build();
      store.update(due.ownerId(), due.conversationId(), paused, null);
      return;
    }
    String operation =
        UUID.nameUUIDFromBytes(
                ("agent-schedule/" + schedule.id() + "/" + schedule.nextRunAt())
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    ConversationMessageCommand trigger =
        ConversationMessageCommand.builder()
            .ownerId(due.ownerId())
            .conversationId(due.conversationId())
            .operationId(operation)
            .requestFingerprint(ContentDigests.sha256(operation))
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .action(ConversationMessageAction.NEW_TASK)
            .content(schedule.instruction())
            .build();
    ConversationMessageView message = conversations.appendMessage(trigger);
    EnqueueTaskCommand command =
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(due.conversationId())
            .operationId(operation)
            .goal(schedule.instruction())
            .triggerMessageId(message.id())
            .scheduled(true)
            .build();
    TaskView admitted = tasks.enqueue(command);
    store.delivered(due.id(), schedule.nextRunAt(), admitted.id());
    if (schedule.runAt() == null) {
      Instant future =
          ScheduleTiming.parse("cron", null, schedule.cron(), schedule.timeZone())
              .nextAfter(store.now());
      next.nextRunAt(future);
    } else {
      next.nextRunAt(null).status("completed");
    }
    AgentSchedule advanced = next.build();
    store.update(due.ownerId(), due.conversationId(), advanced, null);
  }

  private String pauseReason(SessionReference session, String conversation) {
    if (!identity.isActive(session)) {
      return "session_expired";
    }
    return tasks.atConversationLimit(session.ownerId(), conversation) ? "conversation_full" : null;
  }
}
