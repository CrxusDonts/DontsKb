package com.donts.backend.agent.application.schedule;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.schedule.dto.*;
import com.donts.backend.agent.application.schedule.port.ScheduleStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 用户会话和模型工具共享的定时计划管理。工具操作与原始回执同事务写入。 */
@Service
@RequiredArgsConstructor
public class AgentSchedules {
  /** 可投递计划。 */
  private static final String ACTIVE = "active";

  /** 当前登录以及后台设备授权核验。 */
  private final ExecutionIdentity identity;

  /** 会话写序列化入口。 */
  private final ConversationStore conversations;

  /** 运行租约锁。 */
  private final TaskFence fence;

  /** 持久计划。 */
  private final ScheduleStore store;

  @Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  public PageResult<AccountSchedule> accountSchedules(int page, int pageSize) {
    validatePage(page, pageSize);
    return store.accountSchedules(identity.capture().ownerId(), page, pageSize);
  }

  @Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  public PageResult<ScheduleRun> runs(String scheduleId, int page, int pageSize) {
    validatePage(page, pageSize);
    return store.runs(identity.capture().ownerId(), scheduleId, page, pageSize);
  }

  private static void validatePage(int page, int pageSize) {
    if (page < 1 || page > 1_000_000 || pageSize < 1 || pageSize > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Transactional
  public List<AgentSchedule> list(String conversation) {
    SessionReference session = identity.capture();
    conversations.lockForMessage(session.ownerId(), conversation);
    return store.list(session.ownerId(), conversation);
  }

  @Transactional
  public List<AgentSchedule> list(RunLease lease) {
    requireRun(lease);
    return store.list(lease.ownerId(), lease.conversationId());
  }

  @Transactional
  public AgentSchedule create(
      RunLease lease,
      String callId,
      String instruction,
      String type,
      String runAt,
      String cron,
      String timeZone) {
    SessionReference session = requireRun(lease);
    List<String> request = Arrays.asList("create", instruction, type, runAt, cron, timeZone);
    return withReceipt(
        lease,
        callId,
        request,
        () -> {
          AgentSchedule definition =
              definition(instruction, type, runAt, cron, timeZone, store.now());
          AgentSchedule schedule =
              definition.toBuilder()
                  .id(UUID.randomUUID().toString())
                  .createdByTaskId(lease.taskId())
                  .status(ACTIVE)
                  .version(1)
                  .build();
          return store.insert(
              session.ownerId(), lease.conversationId(), session.digest(), schedule);
        });
  }

  @Transactional
  public AgentSchedule change(RunLease lease, String callId, String id, ScheduleChange change) {
    SessionReference session = requireRun(lease);
    return withReceipt(
        lease,
        callId,
        Arrays.asList("change", id, change),
        () -> change(session, lease.conversationId(), id, change));
  }

  @Transactional
  public AgentSchedule change(String conversation, String id, ScheduleChange change) {
    SessionReference session = identity.capture();
    conversations.lockForMessage(session.ownerId(), conversation);
    return change(session, conversation, id, change);
  }

  private AgentSchedule change(
      SessionReference session, String conversation, String id, ScheduleChange request) {
    AgentSchedule previous = store.get(session.ownerId(), conversation, id);
    if (previous == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (request == null
        || request.expectedVersion() == null
        || request.expectedVersion() < 1
        || request.action() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (request.expectedVersion() != previous.version()
        || !List.of("paused", ACTIVE).contains(previous.status())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    boolean active = ACTIVE.equals(previous.status());
    Instant now = store.now();
    AgentSchedule result =
        switch (request.action()) {
          case "pause" -> {
            if (!active) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            yield previous.toBuilder().status("paused").pauseReason("user").nextRunAt(null).build();
          }
          case "cancel" ->
              previous.toBuilder().status("cancelled").pauseReason(null).nextRunAt(null).build();
          case "resume" -> {
            if (active || "conversation_full".equals(previous.pauseReason())) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            Instant next = previous.runAt();
            if (next == null) {
              next =
                  ScheduleTiming.parse("cron", null, previous.cron(), previous.timeZone())
                      .nextAfter(now);
            }
            yield previous.toBuilder().status(ACTIVE).pauseReason(null).nextRunAt(next).build();
          }
          case "edit" -> {
            AgentSchedule edited =
                definition(
                    request.instruction(),
                    request.type(),
                    request.runAt(),
                    request.cron(),
                    request.timeZone(),
                    now);
            yield edited.toBuilder()
                .id(id)
                .createdByTaskId(previous.createdByTaskId())
                .status(previous.status())
                .pauseReason(previous.pauseReason())
                .nextRunAt(active ? edited.nextRunAt() : null)
                .build();
          }
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    AgentSchedule saved = result.toBuilder().version(previous.version() + 1).build();
    return store.update(
        session.ownerId(),
        conversation,
        saved,
        "resume".equals(request.action()) ? session.digest() : null);
  }

  private AgentSchedule definition(
      String instruction, String type, String runAt, String cron, String timeZone, Instant now) {
    if (instruction == null || instruction.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String goal = instruction.strip();
    if (goal.indexOf('\0') >= 0
        || goal.codePointCount(0, goal.length()) > 18000
        || goal.getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ScheduleTiming timing = ScheduleTiming.parse(type, runAt, cron, timeZone);
    return AgentSchedule.builder()
        .instruction(goal)
        .type(type)
        .runAt(timing.runAt())
        .cron(cron)
        .timeZone(timeZone)
        .nextRunAt(timing.nextAfter(now))
        .build();
  }

  private SessionReference requireRun(RunLease lease) {
    fence.assertActive(lease);
    SessionReference session = new SessionReference(lease.ownerId(), lease.sessionDigest());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (!store.writableTask(lease)) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return session;
  }

  private AgentSchedule withReceipt(
      RunLease lease, String callId, Object args, Supplier<AgentSchedule> work) {
    if (callId == null || callId.isBlank() || callId.length() > 200 || callId.indexOf('\0') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String fingerprint = ContentDigests.sha256(JsonUtils.toCanonicalJson(args));
    ScheduleReceipt receipt = store.receipt(lease.taskId(), lease.goalRevision(), callId);
    if (receipt != null) {
      if (!fingerprint.equals(receipt.fingerprint())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return JsonUtils.fromJson(receipt.result(), AgentSchedule.class);
    }
    AgentSchedule result = work.get();
    store.saveReceipt(
        lease.taskId(), lease.goalRevision(), callId, fingerprint, JsonUtils.toJson(result));
    return result;
  }
}
