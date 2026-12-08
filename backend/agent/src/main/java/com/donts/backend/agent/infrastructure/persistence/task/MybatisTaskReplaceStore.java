package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.TaskReplacePort;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.conversation.service.ConversationTitleFormatter;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.embedding.MemoryEmbeddingMapper;
import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;

/** 最近一轮替换重跑的 MyBatis 持久化协作者：在会话行锁事务内收口准入校验、旧任务收尾、软标记、清理与首轮标题重置。 */
@Repository
@RequiredArgsConstructor
public class MybatisTaskReplaceStore implements TaskReplacePort {
  /** 任务投影、软标记与相邻轮次查询 Mapper。 */
  private final TaskMapper tasks;

  /** 会话标题重置与独立消息核验 Mapper。 */
  private final ConversationMapper conversations;

  /** 流消息闭合 Mapper。 */
  private final TaskStreamMapper streams;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 审批提案查询与作废 Mapper。 */
  private final ApprovalMapper approvals;

  /** 最近一次会话压缩锚点读取端口。 */
  private final ConversationCompactionStore compactions;

  /** 后台个人记忆待回顾队列清理 Mapper。 */
  private final MemoryReviewMapper memoryReviews;

  /** 历史情景向量索引清理 Mapper。 */
  private final MemoryEmbeddingMapper memoryEmbeddings;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产只读查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  @Override
  public void prepareAndSupersede(
      String ownerId,
      String conversationId,
      String replaceTaskId,
      long expectedRevision,
      String replacementTaskId,
      String newContent) {
    // 1. 核验旧任务归属、非排队处置、非定时计划及领域状态机替换准入条件。
    TaskRow oldTask = tasks.task(ownerId, replaceTaskId);
    if (oldTask == null || !conversationId.equals(oldTask.getConversationId())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (oldTask.getQueueDisposition() != null || oldTask.getScheduleId() != null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    AgentTask aggregate = toAggregate(oldTask);
    TaskTransition transition = aggregate.prepareReplace(expectedRevision);

    // 2. 核验严格最近一轮约束：无其他活跃/排队任务、无更新可见任务、未被压缩覆盖、其后无独立可见消息。
    if (tasks.hasActiveOrQueuedOtherTask(ownerId, conversationId, replaceTaskId)
        || tasks.hasNewerVisibleTask(ownerId, conversationId, replaceTaskId)
        || conversations.hasStandaloneMessageAfterTask(ownerId, conversationId, replaceTaskId)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ConversationCompactionRecord> latestCompaction =
        compactions.findLatest(ownerId, conversationId);
    if (latestCompaction.isPresent()
        && isCoveredByCompaction(ownerId, oldTask, latestCompaction.get())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    boolean isFirstVisibleTurn =
        !tasks.hasEarlierVisibleTask(ownerId, conversationId, replaceTaskId);

    // 3. 若旧任务处于 waiting_confirmation，同事务取消并递增 fence、作废挂起提案并闭合活跃流。
    if (!transition.next().equals(aggregate)) {
      AgentTask next = transition.next();
      int updated =
          tasks.casUpdateTask(
              aggregate.id(),
              ownerId,
              aggregate.goalRevision(),
              aggregate.fence(),
              next.goal(),
              next.goalRevision(),
              next.status().getCode(),
              next.fence(),
              next.sessionDigest(),
              next.budgetEpoch(),
              next.answer(),
              next.blocker(),
              true);
      if (updated != 1) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      tasks.cancelRunningDelegations(ownerId, replaceTaskId);
      if (transition.invalidatePendingProposals()) {
        approvals.invalidate(replaceTaskId, TaskStatus.CANCELLED.getCode());
      }
      if (transition.closeActiveStream()) {
        StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
        streamSupport.close(ownerId, replaceTaskId, conversationId);
      }
    }

    // 4. 条件软标记 superseded_by_task_id，清理未完成记忆回顾与旧情景向量，并推送旧任务 TASK 事件。
    int marked = tasks.markSuperseded(ownerId, replaceTaskId, replacementTaskId);
    if (marked != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    memoryReviews.deletePendingForTask(ownerId, replaceTaskId);
    memoryEmbeddings.deleteEpisodeEmbedding(ownerId, replaceTaskId);

    TaskRow updatedOld = tasks.task(ownerId, replaceTaskId);
    TaskView oldView = TaskRow.resolveView(updatedOld, temporaryAssets, ownedAssets);
    EventPayload oldPayload = EventPayload.builder().task(oldView).build();
    events.append(updatedOld, ConversationEventKind.TASK, oldPayload);

    // 5. 若被替换的是未手动改名会话的首轮可见任务，立即刷新占位标题并置空 auto_titled_task_id。
    if (isFirstVisibleTurn && newContent != null && !newContent.isBlank()) {
      String placeholder = ConversationTitleFormatter.placeholder(newContent);
      if (conversations.resetPlaceholderTitle(ownerId, conversationId, placeholder) == 1) {
        EventPayload titlePayload = EventPayload.builder().title(placeholder).build();
        events.appendConversationEvent(
            conversationId, ConversationEventKind.TITLE_CHANGED, titlePayload);
      }
    }
  }

  @Override
  public Optional<String> findSupersededTaskId(String ownerId, String replacementTaskId) {
    if (ownerId == null || replacementTaskId == null) {
      return Optional.empty();
    }
    return Optional.ofNullable(tasks.findSupersededTaskId(ownerId, replacementTaskId));
  }

  private AgentTask toAggregate(TaskRow row) {
    List<ProposalRow> taskProposals = approvals.list(row.getId());
    boolean inFlight =
        taskProposals.stream()
            .anyMatch(
                proposal ->
                    ProposalStatus.fromCode(proposal.getStatus()).isInFlightExternalAction());
    boolean pending = approvals.pending(row.getId(), row.getGoalRevision());
    return row.toAggregate(inFlight, pending);
  }

  private boolean isCoveredByCompaction(
      String ownerId, TaskRow oldTask, ConversationCompactionRecord compaction) {
    String anchorTaskId = compaction.anchorTaskId();
    if (anchorTaskId != null) {
      if (anchorTaskId.equals(oldTask.getId())) {
        return true;
      }
      TaskRow anchor = tasks.task(ownerId, anchorTaskId);
      if (anchor != null && oldTask.getCreatedAt() != null && anchor.getCreatedAt() != null) {
        int timeCompare = oldTask.getCreatedAt().compareTo(anchor.getCreatedAt());
        return timeCompare < 0
            || (timeCompare == 0 && oldTask.getId().compareTo(anchor.getId()) <= 0);
      }
    }
    Instant anchorCreatedAt = compaction.anchorCreatedAt();
    return anchorCreatedAt != null
        && oldTask.getCreatedAt() != null
        && !oldTask.getCreatedAt().isAfter(anchorCreatedAt);
  }
}
