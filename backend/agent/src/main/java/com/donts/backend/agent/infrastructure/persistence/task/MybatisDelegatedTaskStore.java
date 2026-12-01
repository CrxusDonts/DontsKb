package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 只在父任务当前租约内登记或完成分工，短事务与父会话串行。 */
@Repository
@RequiredArgsConstructor
public class MybatisDelegatedTaskStore implements DelegatedTaskStore {
  /** 整个父任务的分工上限，覆盖各次执行及各目标修订。 */
  private static final int MAX_CHILDREN = 3;

  /** 尚在执行的分工状态。 */
  private static final String RUNNING = "running";

  /** 派生任务与调用回执。 */
  private final DelegatedTaskMapper delegated;

  /** 先锁父会话，保持与父任务取消和接管相同的锁序。 */
  private final ConversationMapper conversations;

  /** 核对完整运行身份与租约，而非只核对隔离令牌。 */
  private final TaskStreamMapper leases;

  /** 推送完整任务状态以更新派生进度。 */
  private final ConversationEvents events;

  @Override
  @Transactional
  public DelegatedTaskBatch start(
      RunLease lease, String callId, List<DelegatedAssignment> assignments) {
    String call = validatedText(callId, 200);
    if (call.isBlank()
        || assignments == null
        || assignments.isEmpty()
        || assignments.size() > MAX_CHILDREN) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<DelegatedAssignment> normalized =
        assignments.stream().map(MybatisDelegatedTaskStore::normalize).toList();
    List<String> fingerprints =
        normalized.stream().map(value -> ContentDigests.sha256(JsonUtils.toJson(value))).toList();
    if (new HashSet<>(fingerprints).size() != fingerprints.size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    lockLease(lease);
    List<DelegatedTaskRow> current = delegated.current(lease);
    DelegationCall existingCall = delegated.call(lease, call);
    String fingerprint = ContentDigests.sha256(String.join("", fingerprints));
    if (existingCall != null) {
      return replay(fingerprint, existingCall, current);
    }
    return allocate(lease, call, normalized, fingerprints, fingerprint, current);
  }

  @Override
  @Transactional
  public DelegatedTaskView finish(RunLease lease, String id, String status, String summary) {
    if (id == null
        || id.length() != 36
        || status == null
        || !List.of("succeeded", "failed", "cancelled").contains(status)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String text = summary == null || summary.isBlank() ? null : validatedText(summary, 4000);
    lockLease(lease);
    DelegatedTaskRow child = delegated.get(lease, id);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!lease.runId().equals(child.runId())) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (!RUNNING.equals(child.status())) {
      if (!status.equals(child.status()) || !Objects.equals(text, child.summary())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return child.view();
    }
    if (delegated.finish(lease, id, status, text) != 1) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    appendProgress(lease);
    return new DelegatedTaskView(child.id(), child.goal(), status, text);
  }

  private DelegatedTaskBatch allocate(
      RunLease lease,
      String call,
      List<DelegatedAssignment> assignments,
      List<String> fingerprints,
      String fingerprint,
      List<DelegatedTaskRow> current) {
    Map<String, DelegatedTaskRow> known = new HashMap<>();
    for (DelegatedTaskRow row : current) {
      known.put(row.fingerprint(), row);
    }
    long newCount = fingerprints.stream().filter(key -> !known.containsKey(key)).count();
    boolean started = newCount > 0;
    if (started
        && fingerprints.stream()
            .map(known::get)
            .filter(Objects::nonNull)
            .anyMatch(row -> RUNNING.equals(row.status()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    int ordinal = delegated.count(lease);
    if (ordinal + newCount > MAX_CHILDREN) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    List<DelegatedTaskView> views = new ArrayList<>();
    for (int i = 0; i < fingerprints.size(); i++) {
      String key = fingerprints.get(i);
      DelegatedTaskRow row = known.get(key);
      if (row == null) {
        row =
            DelegatedTaskRow.builder()
                .id(UUID.randomUUID().toString())
                .goal(assignments.get(i).goal())
                .status(RUNNING)
                .fingerprint(key)
                .build();
        delegated.insert(lease, ++ordinal, row);
      }
      views.add(row.view());
    }
    String children = JsonUtils.toJson(views.stream().map(DelegatedTaskView::id).toList());
    delegated.record(lease, call, fingerprint, children);
    if (started) {
      appendProgress(lease);
    }
    return new DelegatedTaskBatch(views, started);
  }

  private static DelegatedTaskBatch replay(
      String fingerprint, DelegationCall call, List<DelegatedTaskRow> current) {
    if (!fingerprint.equals(call.fingerprint())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Map<String, DelegatedTaskView> children = new HashMap<>();
    for (DelegatedTaskRow row : current) {
      children.put(row.id(), row.view());
    }
    List<String> ids = List.of(JsonUtils.fromJson(call.childIds(), String[].class));
    return new DelegatedTaskBatch(ids.stream().map(children::get).toList(), false);
  }

  private void lockLease(RunLease lease) {
    if (lease == null
        || conversations.lockConversation(lease.ownerId(), lease.conversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (leases.streamFence(lease) == null) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  private void appendProgress(RunLease lease) {
    events.appendTask(lease.ownerId(), lease.taskId(), ConversationEventKind.TASK);
  }

  private static DelegatedAssignment normalize(DelegatedAssignment assignment) {
    if (assignment == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String goal = validatedText(assignment.goal(), 2000);
    if (goal.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String context = assignment.context() == null ? "" : validatedText(assignment.context(), 12000);
    return new DelegatedAssignment(goal, context);
  }

  private static String validatedText(String value, int max) {
    if (value == null
        || value.codePointCount(0, value.length()) > max
        || value
            .codePoints()
            .anyMatch(
                point ->
                    point == 0
                        || (point >= Character.MIN_SURROGATE
                            && point <= Character.MAX_SURROGATE))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.strip();
  }
}
