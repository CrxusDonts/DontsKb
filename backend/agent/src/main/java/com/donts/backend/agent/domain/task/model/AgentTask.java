package com.donts.backend.agent.domain.task.model;

import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.EnumSet;
import lombok.Builder;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.ToString;
import lombok.experimental.Accessors;

/**
 * 任务聚合根：封装任务身份、目标修订、隔离令牌与全部合法状态迁移规则，不依赖持久化、框架或传输细节。
 */
@Getter
@Accessors(fluent = true)
@Builder(toBuilder = true)
@EqualsAndHashCode
@ToString
public final class AgentTask {
  /**
   * 引导追加时拼接在原目标后的固定中文分隔标记。
   */
  private static final String STEER_SEPARATOR = "\n\n用户引导：";

  /**
   * 允许通过引导推进目标修订的任务状态集合。
   */
  private static final EnumSet<TaskStatus> STEERABLE_STATUSES =
      EnumSet.of(TaskStatus.RUNNING, TaskStatus.WAITING_CONFIRMATION);

  /**
   * 可直接取消进入 CANCELLED 的非运行态集合。
   */
  private static final EnumSet<TaskStatus> DIRECT_CANCELLABLE_STATUSES =
      EnumSet.of(TaskStatus.QUEUED, TaskStatus.WAITING_CONFIRMATION, TaskStatus.BLOCKED);

  /**
   * 允许作为最近一轮被用户修改重跑替换的任务状态集合。
   */
  private static final EnumSet<TaskStatus> REPLACEABLE_STATUSES =
      EnumSet.of(
          TaskStatus.COMPLETED,
          TaskStatus.BLOCKED,
          TaskStatus.CANCELLED,
          TaskStatus.WAITING_CONFIRMATION);

  /**
   * 任务稳定标识。
   */
  private final String id;

  /**
   * 所属会话标识。
   */
  private final String conversationId;

  /**
   * 可信账号标识。
   */
  private final String ownerId;

  /**
   * 当前目标修订号，引导或编辑排队目标后严格单调递增。
   */
  private final long goalRevision;

  /**
   * 持久化执行隔离令牌，每次领取严格递增，防止旧运行迟到写入覆盖新状态。
   */
  private final long fence;

  /**
   * 当前任务生命周期状态。
   */
  private final TaskStatus status;

  /**
   * 当前生效的执行目标正文。
   */
  private final String goal;

  /**
   * 当前活跃运行标识，未处于运行或停止中时可为空。
   */
  private final String currentRunId;

  /**
   * 发起或最近一次控制本任务的设备会话摘要。
   */
  private final String sessionDigest;

  /**
   * 显式恢复时递增的预算周期编号。
   */
  private final int budgetEpoch;

  /**
   * 是否为固定文档工作流驱动的任务（工作流任务不允许中途自由引导或编辑目标）。
   */
  private final boolean workflowBacked;

  /**
   * 是否存在处于 executing 或 unknown 状态的外部操作提案；存在时禁止引导、编辑或盲目恢复。
   */
  private final boolean hasInFlightExternalAction;

  /** 当前目标修订是否存在结果待核实的交付项。 */
  private final boolean hasUnknownDelivery;

  /**
   * 当前目标修订是否存在尚未决断的待确认提案。
   */
  private final boolean hasPendingProposals;

  /**
   * 经核验的最终或部分交付答复正文，未产出时为空。
   */
  private final String answer;

  /**
   * 当前阻塞原因稳定编码，未阻塞时为空。
   */
  private final String blocker;

  /**
   * 若本任务是对已有任务或产物的延续修改，指向父任务标识。
   */
  private final String parentTaskId;

  /**
   * 触发创建本任务的会话消息标识。
   */
  private final String triggerMessageId;

  /**
   * 若本任务是用户明确要求的质量返工，指向被返工的原任务标识。
   */
  private final String reworkOfTaskId;

  /**
   * 若本任务已被用户修改重跑替代，指向替代新任务标识。
   */
  private final String supersededByTaskId;

  /**
   * 调度器领取排队中的任务并分配新的运行标识与递增隔离令牌。
   *
   * @param runId 本次运行唯一标识
   * @return 领取迁移结果
   */
  public TaskTransition claim(String runId) {
    // 1. 仅 QUEUED 状态允许被领取，避免重复分配活跃租约。
    if (status != TaskStatus.QUEUED) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (runId == null || runId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 递增隔离令牌并切换为 RUNNING，清空旧阻塞原因。
    AgentTask next =
        toBuilder()
            .status(TaskStatus.RUNNING)
            .fence(fence + 1)
            .currentRunId(runId.strip())
            .blocker(null)
            .build();
    return TaskTransition.builder()
        .next(next)
        .invalidatePendingProposals(false)
        .openNewBudgetEpoch(false)
        .closeActiveStream(false)
        .requeue(false)
        .eventIntent(TaskEventIntent.TASK)
        .build();
  }

  /**
   * 在任务执行中或等待确认期间追加用户引导并推进目标修订。
   *
   * @param expectedRevision 调用方观察到的目标修订，用于乐观并发防冲突
   * @param instruction 用户补充引导正文
   * @param newSessionDigest 发起引导的可信设备会话摘要
   * @return 引导迁移结果
   */
  public TaskTransition steer(long expectedRevision, String instruction, String newSessionDigest) {
    // 1. 核对修订、外部在途写入、工作流约束与可引导状态。
    requireExpectedRevision(expectedRevision);
    if (hasInFlightExternalAction
        || workflowBacked
        || !STEERABLE_STATUSES.contains(status)
        || instruction == null
        || instruction.isBlank()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 合并并校验新目标正文；若原任务处于等待确认态，引导后直接重新入队。
    String nextGoal = TaskPolicy.goal(goal + STEER_SEPARATOR + instruction.strip());
    boolean requeueNow = status == TaskStatus.WAITING_CONFIRMATION;
    TaskStatus nextStatus = requeueNow ? TaskStatus.QUEUED : status;
    AgentTask next =
        toBuilder()
            .goal(nextGoal)
            .goalRevision(goalRevision + 1)
            .status(nextStatus)
            .sessionDigest(chooseSessionDigest(newSessionDigest))
            .answer(requeueNow ? null : answer)
            .blocker(requeueNow ? null : blocker)
            .hasPendingProposals(false)
            .build();
    return TaskTransition.builder()
        .next(next)
        .invalidatePendingProposals(true)
        .openNewBudgetEpoch(false)
        .closeActiveStream(true)
        .requeue(requeueNow)
        .eventIntent(TaskEventIntent.TASK)
        .build();
  }

  /**
   * 修改尚未开始执行的排队任务目标并递增目标修订。
   *
   * @param expectedRevision 调用方观察到的目标修订
   * @param newGoal 替换后的新目标正文
   * @param newSessionDigest 发起修改的可信设备会话摘要
   * @return 排队目标编辑迁移结果
   */
  public TaskTransition editQueued(long expectedRevision, String newGoal, String newSessionDigest) {
    // 1. 仅允许修改未启动的非工作流排队任务，且不能存在待核实的外部写入。
    requireExpectedRevision(expectedRevision);
    if (hasInFlightExternalAction || workflowBacked || status != TaskStatus.QUEUED) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 校验新目标正文并推进修订号，作废任何挂起的旧提案与旧流。
    String normalizedGoal = TaskPolicy.goal(newGoal);
    AgentTask next =
        toBuilder()
            .goal(normalizedGoal)
            .goalRevision(goalRevision + 1)
            .sessionDigest(chooseSessionDigest(newSessionDigest))
            .hasPendingProposals(false)
            .build();
    return TaskTransition.builder()
        .next(next)
        .invalidatePendingProposals(true)
        .openNewBudgetEpoch(false)
        .closeActiveStream(true)
        .requeue(false)
        .eventIntent(TaskEventIntent.TASK)
        .build();
  }

  /**
   * 显式恢复处于受阻状态的任务，开启新的预算周期并重新入队。
   *
   * @param expectedRevision 调用方观察到的目标修订
   * @param newSessionDigest 发起恢复的可信设备会话摘要
   * @return 恢复迁移结果
   */
  public TaskTransition resume(long expectedRevision, String newSessionDigest) {
    // 1. 仅 BLOCKED 且无在途/未知外部操作时允许恢复，防止误重放外部写入。
    requireExpectedRevision(expectedRevision);
    if (!TaskPolicy.canResume(
        status.getCode(), blocker, workflowBacked, hasInFlightExternalAction, hasUnknownDelivery)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 递增预算周期并切换回 QUEUED，清空旧回答和阻塞原因。
    AgentTask next =
        toBuilder()
            .status(TaskStatus.QUEUED)
            .budgetEpoch(budgetEpoch + 1)
            .sessionDigest(chooseSessionDigest(newSessionDigest))
            .answer(null)
            .blocker(null)
            .currentRunId(null)
            .build();
    return TaskTransition.builder()
        .next(next)
        .invalidatePendingProposals(false)
        .openNewBudgetEpoch(true)
        .closeActiveStream(false)
        .requeue(true)
        .eventIntent(TaskEventIntent.TASK)
        .build();
  }

  /**
   * 请求取消当前任务：非运行态直接取消并作废待批提案，运行态先转为停止中，终态或停止中保持幂等。
   *
   * @return 取消迁移结果
   */
  public TaskTransition cancel() {
    // 1. 排队、待批或受阻任务直接进入 CANCELLED 并作废所有待审批提案。
    if (DIRECT_CANCELLABLE_STATUSES.contains(status)) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.CANCELLED)
              .answer(null)
              .blocker(null)
              .currentRunId(null)
              .hasPendingProposals(false)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(true)
          .openNewBudgetEpoch(false)
          .closeActiveStream(false)
          .requeue(false)
          .eventIntent(TaskEventIntent.TASK)
          .build();
    }
    // 2. 运行中任务先标记为 STOPPING，交由当前运行租约在安全边界收尾。
    if (status == TaskStatus.RUNNING) {
      AgentTask next = toBuilder().status(TaskStatus.STOPPING).build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(false)
          .openNewBudgetEpoch(false)
          .closeActiveStream(false)
          .requeue(false)
          .eventIntent(TaskEventIntent.TASK)
          .build();
    }
    // 3. STOPPING / COMPLETED / CANCELLED 重复取消为幂等空操作。
    return TaskTransition.builder()
        .next(this)
        .invalidatePendingProposals(false)
        .openNewBudgetEpoch(false)
        .closeActiveStream(false)
        .requeue(false)
        .eventIntent(TaskEventIntent.NONE)
        .build();
  }

  /**
   * 校验当前任务是否允许被用户修改重跑替换，并为待确认任务生成取消与提案作废迁移。
   *
   * @param expectedRevision 调用方观察到的目标修订，用于乐观并发防冲突
   * @return 替换前状态收尾迁移（终态任务不改状态，待确认任务转为 CANCELLED 并递增隔离令牌）
   */
  public TaskTransition prepareReplace(long expectedRevision) {
    requireExpectedRevision(expectedRevision);
    if (workflowBacked
        || hasInFlightExternalAction
        || hasUnknownDelivery
        || (supersededByTaskId != null && !supersededByTaskId.isBlank())
        || triggerMessageId == null
        || triggerMessageId.isBlank()
        || !REPLACEABLE_STATUSES.contains(status)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (status == TaskStatus.WAITING_CONFIRMATION) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.CANCELLED)
              .fence(fence + 1)
              .answer(null)
              .blocker(null)
              .currentRunId(null)
              .hasPendingProposals(false)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(true)
          .openNewBudgetEpoch(false)
          .closeActiveStream(true)
          .requeue(false)
          .eventIntent(TaskEventIntent.TASK)
          .build();
    }
    return TaskTransition.builder()
        .next(this)
        .invalidatePendingProposals(false)
        .openNewBudgetEpoch(false)
        .closeActiveStream(false)
        .requeue(false)
        .eventIntent(TaskEventIntent.NONE)
        .build();
  }

  /**
   * 结束本次运行并依据隔离令牌、目标修订漂移及权威交付裁决推进任务终态或暂停态。
   *
   * @param runId 试图收尾的运行标识
   * @param expectedFencing 试图收尾的隔离令牌，必须与聚合当前 fence 一致
   * @param expectedGoalRevision 该运行启动时锁定的目标修订
   * @param assessment 本轮由应用层汇总的逐项交付核验结论，可为空
   * @param forcedBlocker 由运行框架或身份检查强制注入的阻塞编码（如 session_revoked），可为空
   * @return 收尾迁移结果
   */
  public TaskTransition finish(
      String runId,
      long expectedFencing,
      long expectedGoalRevision,
      DeliveryAssessment assessment,
      String forcedBlocker) {
    // 1. 严格校验隔离令牌与运行归属，拒绝失租或过期执行者的迟到写入。
    if (expectedFencing != fence
        || (currentRunId != null && !currentRunId.equals(runId))
        || (status != TaskStatus.RUNNING && status != TaskStatus.STOPPING)) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    // 2. 已进入停止中的任务统一收口为 CANCELLED 并清理未决提案。
    if (status == TaskStatus.STOPPING) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.CANCELLED)
              .answer(null)
              .blocker(null)
              .currentRunId(null)
              .hasPendingProposals(false)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(true)
          .openNewBudgetEpoch(false)
          .closeActiveStream(true)
          .requeue(false)
          .eventIntent(TaskEventIntent.TASK)
          .build();
    }
    // 3. 运行期间目标已被用户引导推进到新修订：丢弃旧运行结果并重新排队以执行新目标。
    if (goalRevision != expectedGoalRevision) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.QUEUED)
              .answer(null)
              .blocker(null)
              .currentRunId(null)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(false)
          .openNewBudgetEpoch(false)
          .closeActiveStream(true)
          .requeue(true)
          .eventIntent(TaskEventIntent.TASK)
          .build();
    }
    // 4. 存在挂起提案且裁决或阻塞码指示等待用户决策时，转入 WAITING_CONFIRMATION。
    boolean awaitingDecision =
        hasPendingProposals
            && ((assessment != null && assessment.isAwaitingDecision())
                || TaskBlockerCode.APPROVAL_REQUIRED.getCode().equals(forcedBlocker));
    if (awaitingDecision) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.WAITING_CONFIRMATION)
              .answer(null)
              .blocker(null)
              .currentRunId(null)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(false)
          .openNewBudgetEpoch(false)
          .closeActiveStream(true)
          .requeue(false)
          .eventIntent(TaskEventIntent.APPROVAL)
          .build();
    }
    // 5. 无强制阻塞且所有必选交付项全部满足时，原子提交 COMPLETED 与权威答复。
    if (forcedBlocker == null && assessment != null && assessment.isComplete()) {
      AgentTask next =
          toBuilder()
              .status(TaskStatus.COMPLETED)
              .answer(assessment.answer())
              .blocker(null)
              .currentRunId(null)
              .build();
      return TaskTransition.builder()
          .next(next)
          .invalidatePendingProposals(false)
          .openNewBudgetEpoch(false)
          .closeActiveStream(true)
          .requeue(false)
          .eventIntent(TaskEventIntent.RESULT)
          .build();
    }
    // 6. 其余路径落为 BLOCKED；若已存在部分正式交付成果，保留已交付项与可用答复，同时作废无效挂起提案。
    String blockerCode = resolveBlocker(assessment, forcedBlocker);
    String preservedAnswer =
        assessment != null && assessment.verdict() == DeliveryVerdict.PARTIAL_DELIVERED
            ? assessment.answer()
            : null;
    AgentTask next =
        toBuilder()
            .status(TaskStatus.BLOCKED)
            .answer(preservedAnswer)
            .blocker(blockerCode)
            .currentRunId(null)
            .hasPendingProposals(false)
            .build();
    return TaskTransition.builder()
        .next(next)
        .invalidatePendingProposals(true)
        .openNewBudgetEpoch(false)
        .closeActiveStream(true)
        .requeue(false)
        .eventIntent(TaskEventIntent.ERROR)
        .build();
  }

  private void requireExpectedRevision(long expectedRevision) {
    if (goalRevision != expectedRevision) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private String chooseSessionDigest(String candidate) {
    return candidate == null || candidate.isBlank() ? sessionDigest : candidate;
  }

  private String resolveBlocker(DeliveryAssessment assessment, String forcedBlocker) {
    if (forcedBlocker != null && !forcedBlocker.isBlank()) {
      return forcedBlocker;
    }
    if (assessment != null
        && assessment.blockerCode() != null
        && !assessment.blockerCode().isBlank()) {
      return assessment.blockerCode();
    }
    if (assessment != null && assessment.verdict() == DeliveryVerdict.PARTIAL_DELIVERED) {
      return TaskBlockerCode.PARTIAL_DELIVERY.getCode();
    }
    return TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode();
  }
}
