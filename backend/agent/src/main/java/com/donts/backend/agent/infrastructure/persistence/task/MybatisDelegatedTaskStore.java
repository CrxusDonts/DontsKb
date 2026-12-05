package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.material.dto.ExecutionResultContent;
import com.donts.backend.agent.application.material.port.ExecutionResultReader;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskDetailView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskMaterialView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedRunCancellation;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.domain.task.model.DelegatedStepStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.CollectionUtils;

/**
 * 在父任务租约保护下管理派生子任务的准入、轨迹步骤落库、按需详情读取与运行中单停。
 */
@Repository
@RequiredArgsConstructor
public class MybatisDelegatedTaskStore implements DelegatedTaskStore {
  /**
   * 单次委派工具调用允许的最大并行子任务数。
   */
  private static final int MAX_PER_CALL = 3;

  /**
   * 单个目标修订内累计允许派生的最大子任务数（含失败或取消后的重试）。
   */
  private static final int MAX_PER_GOAL_REVISION = 9;

  /**
   * 单个派生子任务默认允许的最大模型迭代轮次。
   */
  private static final int DEFAULT_MAX_ITERATIONS = 12;

  /**
   * 详情接口从 ExecutionResults 回读完整产出时的 UTF-8 字节上限（64KiB）。
   */
  private static final int MAX_FULL_OUTPUT_BYTES = 64 * 1024;

  /**
   * 用户手动单停时的脱敏中文说明。
   */
  private static final String USER_CANCELLED_MESSAGE = "已由用户手动停止该子任务。";

  /**
   * 派生任务与步骤持久化 Mapper。
   */
  private final DelegatedTaskMapper delegated;

  /**
   * 先锁父会话，保持与父任务取消和接管相同的锁序。
   */
  private final ConversationMapper conversations;

  /**
   * 核对完整运行身份与租约，而非只核对隔离令牌。
   */
  private final TaskStreamMapper leases;

  /**
   * 父任务归属与所属会话查询入口（用于单停接口获取会话锁目标）。
   */
  private final TaskMapper tasks;

  /**
   * 推送轻量任务摘要事件以同步派生进度与轨迹版本。
   */
  private final ConversationEvents events;

  /**
   * 按账号归属回读超长执行结果正文的只读端口。
   */
  private final ObjectProvider<ExecutionResultReader> resultReader;

  /**
   * 进程内活跃子任务的取消信号通知端口。
   */
  private final ObjectProvider<DelegatedRunCancellation> runCancellation;

  /**
   * 可信系统时钟，统一生成微秒精度时间戳与耗时。
   */
  private final Clock clock;

  @Override
  @Transactional
  public DelegatedTaskBatch start(
      RunLease lease, String callId, List<DelegatedAssignment> assignments) {
    // 1. 校验调用标识、单批数量上限与每项分工字段，拒绝同批重复指纹。
    String call = DelegatedTaskSupport.validatedText(callId, 200);
    if (call.isBlank()
        || CollectionUtils.isEmpty(assignments)
        || assignments.size() > MAX_PER_CALL) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<DelegatedAssignment> normalized =
        assignments.stream().map(DelegatedTaskSupport::normalizeAssignment).toList();
    List<String> fingerprints =
        normalized.stream().map(value -> ContentDigests.sha256(JsonUtils.toJson(value))).toList();
    if (new HashSet<>(fingerprints).size() != fingerprints.size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 锁定父会话并核验活跃租约，同 callId 幂等重放，新 callId 按目标修订配额登记。
    lockLease(lease);
    List<DelegatedTaskRow> current = delegated.current(lease);
    DelegationCall existingCall = delegated.call(lease, call);
    String fingerprint = ContentDigests.sha256(String.join("", fingerprints));
    if (existingCall != null) {
      return DelegatedTaskSupport.replayBatch(fingerprint, existingCall, current);
    }
    return allocate(lease, call, normalized, fingerprints, fingerprint, current);
  }

  @Override
  @Transactional
  public void recordIteration(RunLease lease, String childId, int iteration, String activity) {
    if (childId == null || childId.length() != 36 || iteration < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String safeActivity = DelegatedTaskSupport.optionalTrimmed(activity, 200);
    lockLease(lease);
    if (delegated.updateIteration(lease, childId, iteration, safeActivity) == 1) {
      appendProgress(lease);
    }
  }

  @Override
  @Transactional
  public DelegatedTaskStepView recordStepStart(
      RunLease lease,
      String childId,
      String kind,
      String title,
      String detailSummary,
      String inputJson,
      String activity) {
    if (childId == null || childId.length() != 36 || kind == null || title == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String safeTitle = DelegatedTaskSupport.clipText(title.strip(), 200);
    if (safeTitle.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 锁定父会话并核实子任务仍属于当前运行且处于 running 状态后，写入新步骤并推送摘要事件。
    lockLease(lease);
    return steps()
        .startStep(
            lease, childId, kind, safeTitle, detailSummary, inputJson, activity, nowMicros());
  }

  @Override
  @Transactional
  public void finishStep(
      RunLease lease,
      String childId,
      String stepId,
      String status,
      String detailSummary,
      String outputPreview,
      String materialId,
      Long durationMs,
      String nextActivity) {
    if (childId == null
        || childId.length() != 36
        || stepId == null
        || stepId.length() != 36
        || status == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    lockLease(lease);
    steps()
        .finishStep(
            lease,
            childId,
            stepId,
            status,
            detailSummary,
            outputPreview,
            materialId,
            durationMs,
            nextActivity,
            nowMicros());
  }

  @Override
  @Transactional
  public void recordThinkingStep(
      RunLease lease,
      String childId,
      String title,
      String detailSummary,
      String thinkingText,
      Long durationMs) {
    if (childId == null || childId.length() != 36 || StringUtils.isBlank(thinkingText)) {
      return;
    }
    lockLease(lease);
    steps()
        .recordThinking(
            lease, childId, title, detailSummary, thinkingText, durationMs, nowMicros());
  }

  @Override
  @Transactional
  public void recordErrorStep(
      RunLease lease,
      String childId,
      String status,
      String title,
      String detailSummary,
      String diagnostic) {
    if (childId == null || childId.length() != 36 || status == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    lockLease(lease);
    steps().recordError(lease, childId, status, title, detailSummary, diagnostic, nowMicros());
  }

  @Override
  @Transactional
  public DelegatedTaskView finish(RunLease lease, String id, String status, String summary) {
    DelegatedTaskOutcome outcome =
        DelegatedTaskOutcome.builder().status(status).summary(summary).build();
    return finish(lease, id, outcome);
  }

  @Override
  @Transactional
  public DelegatedTaskView finish(RunLease lease, String id, DelegatedTaskOutcome outcome) {
    // 1. 校验终态入参与各字段长度上限。
    DelegatedTaskOutcome normalized = DelegatedTaskSupport.validateOutcome(id, outcome);
    // 2. 锁定父会话并校验租约，已终态时按幂等语义核对，运行中则原子更新终态并闭合残余步骤。
    lockLease(lease);
    DelegatedTaskRow child = delegated.get(lease, id);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!lease.runId().equals(child.runId())) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (!DelegatedTaskSupport.RUNNING.equals(child.status())) {
      if (!normalized.status().equals(child.status())
          || !Objects.equals(normalized.summary(), child.summary())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return child.view();
    }
    return persistTerminalOutcome(lease, child, normalized);
  }

  @Override
  @Transactional(readOnly = true)
  public Optional<DelegatedTaskView> findCurrent(RunLease lease, String id) {
    if (lease == null || id == null || id.length() != 36) {
      return Optional.empty();
    }
    DelegatedTaskRow row = delegated.get(lease, id);
    return row == null ? Optional.empty() : Optional.of(row.view());
  }

  @Override
  @Transactional(readOnly = true)
  public Optional<String> fullResultRef(RunLease lease, String id) {
    if (lease == null || id == null || id.length() != 36) {
      return Optional.empty();
    }
    DelegatedTaskRow row = delegated.get(lease, id);
    if (row == null || StringUtils.isBlank(row.fullResultRef())) {
      return Optional.empty();
    }
    return Optional.of(row.fullResultRef());
  }

  @Override
  @Transactional(readOnly = true)
  public DelegatedTaskDetailView detail(
      String ownerId, String taskId, String childId, int afterStep) {
    // 1. 校验账号、任务、子任务标识及增量步骤游标。
    if (StringUtils.isBlank(ownerId) || StringUtils.isBlank(taskId) || afterStep < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String validChildId = UuidStrings.require(childId);
    DelegatedTaskRow child = delegated.findOwned(ownerId, taskId, validChildId);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 2. 按需拉取增量步骤与关联冻结材料列表。
    List<DelegatedTaskStepView> stepViews =
        delegated.stepsAfter(ownerId, taskId, validChildId, afterStep).stream()
            .map(DelegatedTaskStepRow::view)
            .toList();
    List<DelegatedTaskMaterialView> materials =
        delegated.materials(ownerId, taskId, validChildId).stream()
            .map(DelegatedTaskMaterialRow::view)
            .toList();
    // 3. 当存在超长结果引用时从 ExecutionResults 回读至多 64KiB 正文，过期或不可用时降级回退摘要。
    String fullOutput = child.summary();
    boolean outputTruncated = child.truncated();
    if (child.fullResultRef() != null) {
      ExecutionResultReader reader = resultReader == null ? null : resultReader.getIfAvailable();
      if (reader != null) {
        Optional<ExecutionResultContent> loaded =
            reader.readOwnedPrefix(
                ownerId,
                taskId,
                child.goalRevision(),
                child.fullResultRef(),
                MAX_FULL_OUTPUT_BYTES);
        if (loaded.isPresent()) {
          fullOutput = loaded.get().content();
          outputTruncated = loaded.get().truncated();
        }
      }
    }
    return DelegatedTaskDetailView.builder()
        .task(child.view())
        .context(child.contextText())
        .fullOutput(fullOutput)
        .outputTruncated(outputTruncated)
        .fullResultRef(child.fullResultRef())
        .errorDiagnostic(child.errorDiagnostic())
        .steps(stepViews)
        .materials(materials)
        .build();
  }

  @Override
  @Transactional
  public DelegatedTaskView cancel(String ownerId, String taskId, String childId) {
    // 1. 校验归属并按统一锁序锁定父会话，已终态时幂等返回当前视图。
    if (StringUtils.isBlank(ownerId) || StringUtils.isBlank(taskId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String validChildId = UuidStrings.require(childId);
    TaskRow parent = tasks.task(ownerId, taskId);
    if (parent == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (conversations.lockConversation(ownerId, parent.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    DelegatedTaskRow child = delegated.findOwned(ownerId, taskId, validChildId);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!DelegatedTaskSupport.RUNNING.equals(child.status())) {
      return child.view();
    }
    // 2. 原子将子任务标记为 cancelled、闭合运行中步骤、追加取消步骤并推送轻量 TASK 事件。
    Instant finishedAt = nowMicros();
    Integer durationMs =
        DelegatedTaskSupport.resolveDurationMs(null, child.startedAt(), finishedAt);
    String errorCode = DelegatedErrorCode.CANCELLED_BY_USER.getCode();
    int updated =
        delegated.cancelOwned(
            ownerId,
            taskId,
            validChildId,
            errorCode,
            USER_CANCELLED_MESSAGE,
            finishedAt,
            durationMs);
    if (updated == 1) {
      String cancelledStep = DelegatedStepStatus.CANCELLED.getCode();
      delegated.closeRunningSteps(validChildId, taskId, ownerId, cancelledStep, finishedAt);
      steps()
          .insertErrorStep(
              validChildId,
              taskId,
              ownerId,
              cancelledStep,
              DelegatedErrorCode.CANCELLED_BY_USER.getDesc(),
              USER_CANCELLED_MESSAGE,
              null,
              finishedAt);
      events.appendTask(ownerId, taskId, ConversationEventKind.TASK);
      notifyActiveRunCancelled(validChildId);
    }
    DelegatedTaskRow saved = delegated.findOwned(ownerId, taskId, validChildId);
    return saved == null ? child.view() : saved.view();
  }

  private DelegatedTaskView persistTerminalOutcome(
      RunLease lease, DelegatedTaskRow child, DelegatedTaskOutcome outcome) {
    Instant finishedAt = nowMicros();
    Integer durationMs =
        DelegatedTaskSupport.resolveDurationMs(outcome.durationMs(), child.startedAt(), finishedAt);
    int updated =
        delegated.finish(
            lease,
            child.id(),
            outcome.status(),
            outcome.summary(),
            outcome.errorCode(),
            outcome.errorMessage(),
            outcome.errorDiagnostic(),
            outcome.truncated(),
            outcome.fullResultRef(),
            outcome.fullResultChars(),
            finishedAt,
            durationMs);
    if (updated != 1) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    String stepTerminal =
        DelegatedTaskSupport.CANCELLED.equals(outcome.status())
            ? DelegatedStepStatus.CANCELLED.getCode()
            : DelegatedStepStatus.FAILED.getCode();
    delegated.closeRunningSteps(
        child.id(), lease.taskId(), lease.ownerId(), stepTerminal, finishedAt);
    if (!DelegatedTaskSupport.SUCCEEDED.equals(outcome.status())
        && (outcome.errorCode() != null || outcome.errorMessage() != null)) {
      String errorTitle =
          DelegatedTaskSupport.resolveErrorTitle(outcome.errorCode(), outcome.status());
      String detail = outcome.errorMessage() != null ? outcome.errorMessage() : outcome.summary();
      steps()
          .insertErrorStep(
              child.id(),
              lease.taskId(),
              lease.ownerId(),
              stepTerminal,
              errorTitle,
              detail,
              outcome.errorDiagnostic(),
              finishedAt);
    }
    appendProgress(lease);
    DelegatedTaskRow saved = delegated.get(lease, child.id());
    return saved == null ? child.view() : saved.view();
  }

  private DelegatedTaskBatch allocate(
      RunLease lease,
      String call,
      List<DelegatedAssignment> assignments,
      List<String> fingerprints,
      String fingerprint,
      List<DelegatedTaskRow> current) {
    // 仅索引 running 与 succeeded 行，与部分唯一索引语义一致，允许失败或取消后重派同一目标。
    Map<String, DelegatedTaskRow> activeOrSucceeded = new HashMap<>();
    for (DelegatedTaskRow row : current) {
      if (DelegatedTaskSupport.RUNNING.equals(row.status())
          || DelegatedTaskSupport.SUCCEEDED.equals(row.status())) {
        activeOrSucceeded.put(row.fingerprint(), row);
      }
    }
    long newCount =
        fingerprints.stream().filter(key -> !activeOrSucceeded.containsKey(key)).count();
    boolean started = newCount > 0;
    if (started
        && fingerprints.stream()
            .map(activeOrSucceeded::get)
            .filter(Objects::nonNull)
            .anyMatch(row -> DelegatedTaskSupport.RUNNING.equals(row.status()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    int ordinal = delegated.countInGoalRevision(lease);
    if (ordinal + newCount > MAX_PER_GOAL_REVISION) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    Instant startedAt = nowMicros();
    List<DelegatedTaskView> views = new ArrayList<>();
    for (int i = 0; i < fingerprints.size(); i++) {
      String key = fingerprints.get(i);
      DelegatedTaskRow row = activeOrSucceeded.get(key);
      if (row == null) {
        DelegatedAssignment item = assignments.get(i);
        row =
            DelegatedTaskSupport.newRunningRow(lease, key, item, DEFAULT_MAX_ITERATIONS, startedAt);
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

  private void notifyActiveRunCancelled(String childId) {
    DelegatedRunCancellation registry =
        runCancellation == null ? null : runCancellation.getIfAvailable();
    if (registry == null) {
      return;
    }
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              registry.cancel(childId);
            }
          });
    } else {
      registry.cancel(childId);
    }
  }

  private DelegatedTaskSteps steps() {
    return new DelegatedTaskSteps(delegated, events);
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

  private Instant nowMicros() {
    return clock.instant().truncatedTo(ChronoUnit.MICROS);
  }
}
