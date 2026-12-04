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
import com.donts.backend.agent.domain.task.model.DelegatedStepKind;
import com.donts.backend.agent.domain.task.model.DelegatedStepStatus;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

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
   * 尚在执行的分工状态编码。
   */
  private static final String RUNNING = "running";

  /**
   * 成功完成的分工状态编码。
   */
  private static final String SUCCEEDED = "succeeded";

  /**
   * 执行失败的分工状态编码。
   */
  private static final String FAILED = "failed";

  /**
   * 被用户或父任务取消的分工状态编码。
   */
  private static final String CANCELLED = "cancelled";

  /**
   * 允许通过终态接口提交的状态集合。
   */
  private static final Set<String> TERMINAL_STATUSES = Set.of(SUCCEEDED, FAILED, CANCELLED);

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
    String call = validatedText(callId, 200);
    if (call.isBlank()
        || assignments == null
        || assignments.isEmpty()
        || assignments.size() > MAX_PER_CALL) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<DelegatedAssignment> normalized =
        assignments.stream().map(MybatisDelegatedTaskStore::normalize).toList();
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
      return replay(fingerprint, existingCall, current);
    }
    return allocate(lease, call, normalized, fingerprints, fingerprint, current);
  }

  @Override
  @Transactional
  public void recordIteration(RunLease lease, String childId, int iteration, String activity) {
    if (childId == null || childId.length() != 36 || iteration < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String safeActivity = optionalTrimmed(activity, 200);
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
    String safeTitle = clipText(title.strip(), 200);
    if (safeTitle.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 1. 锁定父会话并核实子任务仍属于当前运行且处于 running 状态。
    lockLease(lease);
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId()) || !RUNNING.equals(child.status())) {
      return null;
    }
    // 2. 写入新步骤并原子递增工具计数、轨迹版本与轻量当前活动，再推送 TASK 摘要事件。
    int stepNo = delegated.nextStepNo(childId);
    Instant now = nowMicros();
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(kind)
            .status(DelegatedStepStatus.RUNNING.getCode())
            .title(safeTitle)
            .detailSummary(optionalClipped(detailSummary, 1000))
            .inputJson(optionalClipped(inputJson, 8192))
            .outputPreview(null)
            .materialId(null)
            .durationMs(null)
            .startedAt(now)
            .finishedAt(null)
            .build();
    delegated.insertStep(childId, lease.taskId(), lease.ownerId(), step);
    int toolDelta = DelegatedStepKind.TOOL_CALL.getCode().equals(kind) ? 1 : 0;
    delegated.touchProgress(lease, childId, toolDelta, optionalTrimmed(activity, 200));
    appendProgress(lease);
    return step.view();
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
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId())) {
      return;
    }
    Instant finishedAt = nowMicros();
    String safeMaterial =
        materialId != null && materialId.length() == 36 ? materialId.strip() : null;
    int updated =
        delegated.finishStep(
            childId,
            lease.taskId(),
            lease.ownerId(),
            stepId,
            status,
            optionalClipped(detailSummary, 1000),
            optionalClipped(outputPreview, 4096),
            safeMaterial,
            toBoundedInt(durationMs),
            finishedAt);
    if (updated == 1) {
      delegated.touchProgress(lease, childId, 0, optionalTrimmed(nextActivity, 200));
      appendProgress(lease);
    }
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
    if (childId == null
        || childId.length() != 36
        || thinkingText == null
        || thinkingText.isBlank()) {
      return;
    }
    lockLease(lease);
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId()) || !RUNNING.equals(child.status())) {
      return;
    }
    int stepNo = delegated.nextStepNo(childId);
    Instant finishedAt = nowMicros();
    long millis = durationMs == null || durationMs < 0 ? 0L : durationMs;
    Instant startedAt = finishedAt.minusMillis(millis);
    String safeTitle = clipText(title == null || title.isBlank() ? "思考分析" : title.strip(), 200);
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(DelegatedStepKind.THINKING.getCode())
            .status(DelegatedStepStatus.COMPLETED.getCode())
            .title(safeTitle)
            .detailSummary(optionalClipped(detailSummary, 500))
            .inputJson(null)
            .outputPreview(optionalClipped(thinkingText, 4096))
            .materialId(null)
            .durationMs(millis)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .build();
    delegated.insertStep(childId, lease.taskId(), lease.ownerId(), step);
    delegated.touchProgress(lease, childId, 0, null);
    appendProgress(lease);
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
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId())) {
      return;
    }
    insertErrorStep(
        childId,
        lease.taskId(),
        lease.ownerId(),
        status,
        title,
        detailSummary,
        diagnostic,
        nowMicros());
    if (delegated.touchProgress(lease, childId, 0, null) == 1) {
      appendProgress(lease);
    }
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
    DelegatedTaskOutcome normalized = validateOutcome(id, outcome);
    // 2. 锁定父会话并校验租约，已终态时按幂等语义核对，运行中则原子更新终态并闭合残余步骤。
    lockLease(lease);
    DelegatedTaskRow child = delegated.get(lease, id);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!lease.runId().equals(child.runId())) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (!RUNNING.equals(child.status())) {
      if (!normalized.status().equals(child.status())
          || !Objects.equals(normalized.summary(), child.summary())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return child.view();
    }
    return persistTerminalOutcome(lease, child, normalized);
  }

  private static DelegatedTaskOutcome validateOutcome(String id, DelegatedTaskOutcome outcome) {
    if (id == null
        || id.length() != 36
        || outcome == null
        || outcome.status() == null
        || !TERMINAL_STATUSES.contains(outcome.status())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String text =
        outcome.summary() == null || outcome.summary().isBlank()
            ? null
            : validatedText(outcome.summary(), 4000);
    String fullResultRef =
        outcome.fullResultRef() == null || outcome.fullResultRef().isBlank()
            ? null
            : UuidStrings.require(outcome.fullResultRef());
    return DelegatedTaskOutcome.builder()
        .status(outcome.status())
        .summary(text)
        .errorCode(optionalTrimmed(outcome.errorCode(), 48))
        .errorMessage(optionalTrimmed(outcome.errorMessage(), 500))
        .errorDiagnostic(optionalTrimmed(outcome.errorDiagnostic(), 500))
        .truncated(outcome.truncated())
        .fullResultRef(fullResultRef)
        .fullResultChars(outcome.fullResultChars())
        .durationMs(outcome.durationMs())
        .build();
  }

  private DelegatedTaskView persistTerminalOutcome(
      RunLease lease, DelegatedTaskRow child, DelegatedTaskOutcome outcome) {
    Instant finishedAt = nowMicros();
    Integer durationMs = resolveDurationMs(outcome.durationMs(), child.startedAt(), finishedAt);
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
        CANCELLED.equals(outcome.status())
            ? DelegatedStepStatus.CANCELLED.getCode()
            : DelegatedStepStatus.FAILED.getCode();
    delegated.closeRunningSteps(
        child.id(), lease.taskId(), lease.ownerId(), stepTerminal, finishedAt);
    if (!SUCCEEDED.equals(outcome.status())
        && (outcome.errorCode() != null || outcome.errorMessage() != null)) {
      String errorTitle = resolveErrorTitle(outcome.errorCode(), outcome.status());
      String detail = outcome.errorMessage() != null ? outcome.errorMessage() : outcome.summary();
      insertErrorStep(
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
    if (row == null || row.fullResultRef() == null || row.fullResultRef().isBlank()) {
      return Optional.empty();
    }
    return Optional.of(row.fullResultRef());
  }

  @Override
  @Transactional(readOnly = true)
  public DelegatedTaskDetailView detail(
      String ownerId, String taskId, String childId, int afterStep) {
    // 1. 校验账号、任务、子任务标识及增量步骤游标。
    if (ownerId == null
        || ownerId.isBlank()
        || taskId == null
        || taskId.isBlank()
        || afterStep < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String validChildId = UuidStrings.require(childId);
    DelegatedTaskRow child = delegated.findOwned(ownerId, taskId, validChildId);
    if (child == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 2. 按需拉取增量步骤与关联冻结材料列表。
    List<DelegatedTaskStepView> steps =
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
        .steps(steps)
        .materials(materials)
        .build();
  }

  @Override
  @Transactional
  public DelegatedTaskView cancel(String ownerId, String taskId, String childId) {
    // 1. 校验归属并按统一锁序锁定父会话，已终态时幂等返回当前视图。
    if (ownerId == null || ownerId.isBlank() || taskId == null || taskId.isBlank()) {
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
    if (!RUNNING.equals(child.status())) {
      return child.view();
    }
    // 2. 原子将子任务标记为 cancelled、闭合运行中步骤、追加取消步骤并推送轻量 TASK 事件。
    Instant finishedAt = nowMicros();
    Integer durationMs = resolveDurationMs(null, child.startedAt(), finishedAt);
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
      insertErrorStep(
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
      if (RUNNING.equals(row.status()) || SUCCEEDED.equals(row.status())) {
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
            .anyMatch(row -> RUNNING.equals(row.status()))) {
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
            DelegatedTaskRow.builder()
                .id(UUID.randomUUID().toString())
                .parentTaskId(lease.taskId())
                .ownerId(lease.ownerId())
                .goalRevision(lease.goalRevision())
                .runId(lease.runId())
                .fingerprint(key)
                .goal(item.goal())
                .role(item.role())
                .contextText(item.context())
                .status(RUNNING)
                .summary(null)
                .currentActivity(null)
                .iterationCount(0)
                .maxIterations(DEFAULT_MAX_ITERATIONS)
                .toolCallCount(0)
                .traceVersion(0)
                .errorCode(null)
                .errorMessage(null)
                .errorDiagnostic(null)
                .truncated(false)
                .fullResultRef(null)
                .fullResultChars(null)
                .startedAt(startedAt)
                .finishedAt(null)
                .durationMs(null)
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

  private void insertErrorStep(
      String childId,
      String parentTaskId,
      String ownerId,
      String status,
      String title,
      String detailSummary,
      String diagnostic,
      Instant now) {
    int stepNo = delegated.nextStepNo(childId);
    String safeTitle = clipText(title == null || title.isBlank() ? "异常记录" : title.strip(), 200);
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(DelegatedStepKind.ERROR.getCode())
            .status(status)
            .title(safeTitle)
            .detailSummary(optionalClipped(detailSummary, 500))
            .inputJson(null)
            .outputPreview(optionalClipped(diagnostic, 500))
            .materialId(null)
            .durationMs(null)
            .startedAt(now)
            .finishedAt(now)
            .build();
    delegated.insertStep(childId, parentTaskId, ownerId, step);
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

  private static Integer resolveDurationMs(Long explicit, Instant startedAt, Instant finishedAt) {
    if (explicit != null && explicit >= 0) {
      return toBoundedInt(explicit);
    }
    if (startedAt == null || finishedAt == null) {
      return null;
    }
    long millis = Math.max(0L, Duration.between(startedAt, finishedAt).toMillis());
    return toBoundedInt(millis);
  }

  private static Integer toBoundedInt(Long value) {
    if (value == null || value < 0) {
      return null;
    }
    return value > Integer.MAX_VALUE ? Integer.MAX_VALUE : value.intValue();
  }

  private static String resolveErrorTitle(String errorCode, String status) {
    if (errorCode != null) {
      for (DelegatedErrorCode code : DelegatedErrorCode.values()) {
        if (code.getCode().equals(errorCode)) {
          return code.getDesc();
        }
      }
    }
    return CANCELLED.equals(status) ? "已取消" : "执行失败";
  }

  private static DelegatedAssignment normalize(DelegatedAssignment assignment) {
    if (assignment == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String goal = validatedText(assignment.goal(), 2000);
    if (goal.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String rawContext = assignment.context();
    String context =
        rawContext == null || rawContext.isBlank() ? null : validatedText(rawContext, 12000);
    String rawRole = assignment.role();
    String role = rawRole == null || rawRole.isBlank() ? null : validatedText(rawRole, 40);
    return new DelegatedAssignment(goal, context, role);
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

  private static String optionalTrimmed(String value, int maxCodePoints) {
    if (value == null || value.isBlank()) {
      return null;
    }
    String clean = value.replace("\u0000", "").strip();
    return clean.isEmpty() ? null : clipText(clean, maxCodePoints);
  }

  private static String optionalClipped(String value, int maxCodePoints) {
    if (value == null || value.isEmpty()) {
      return null;
    }
    String clean = value.replace("\u0000", "");
    return clean.isBlank() ? null : clipText(clean, maxCodePoints);
  }

  private static String clipText(String value, int maxCodePoints) {
    if (value.codePointCount(0, value.length()) <= maxCodePoints) {
      return value;
    }
    return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
  }
}
