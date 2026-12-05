package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.DelegatedStepKind;
import com.donts.backend.agent.domain.task.model.DelegatedStepStatus;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import java.time.Instant;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/** 派生子任务轨迹步骤（工具、思考、异常）的持久化写入协作者。 */
@RequiredArgsConstructor
final class DelegatedTaskSteps {
  /** 派生任务与步骤持久化 Mapper。 */
  private final DelegatedTaskMapper delegated;

  /** 推送轻量任务摘要事件以同步轨迹版本。 */
  private final ConversationEvents events;

  DelegatedTaskStepView startStep(
      RunLease lease,
      String childId,
      String kind,
      String safeTitle,
      String detailSummary,
      String inputJson,
      String activity,
      Instant now) {
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null
        || !lease.runId().equals(child.runId())
        || !DelegatedTaskSupport.RUNNING.equals(child.status())) {
      return null;
    }
    int stepNo = delegated.nextStepNo(childId);
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(kind)
            .status(DelegatedStepStatus.RUNNING.getCode())
            .title(safeTitle)
            .detailSummary(DelegatedTaskSupport.optionalClipped(detailSummary, 1000))
            .inputJson(DelegatedTaskSupport.optionalClipped(inputJson, 8192))
            .outputPreview(null)
            .materialId(null)
            .durationMs(null)
            .startedAt(now)
            .finishedAt(null)
            .build();
    delegated.insertStep(childId, lease.taskId(), lease.ownerId(), step);
    int toolDelta = DelegatedStepKind.TOOL_CALL.getCode().equals(kind) ? 1 : 0;
    delegated.touchProgress(
        lease, childId, toolDelta, DelegatedTaskSupport.optionalTrimmed(activity, 200));
    events.appendTask(lease.ownerId(), lease.taskId(), ConversationEventKind.TASK);
    return step.view();
  }

  void finishStep(
      RunLease lease,
      String childId,
      String stepId,
      String status,
      String detailSummary,
      String outputPreview,
      String materialId,
      Long durationMs,
      String nextActivity,
      Instant finishedAt) {
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId())) {
      return;
    }
    String safeMaterial =
        materialId != null && materialId.length() == 36 ? materialId.strip() : null;
    int updated =
        delegated.finishStep(
            childId,
            lease.taskId(),
            lease.ownerId(),
            stepId,
            status,
            DelegatedTaskSupport.optionalClipped(detailSummary, 1000),
            DelegatedTaskSupport.optionalClipped(outputPreview, 4096),
            safeMaterial,
            DelegatedTaskSupport.toBoundedInt(durationMs),
            finishedAt);
    if (updated == 1) {
      delegated.touchProgress(
          lease, childId, 0, DelegatedTaskSupport.optionalTrimmed(nextActivity, 200));
      events.appendTask(lease.ownerId(), lease.taskId(), ConversationEventKind.TASK);
    }
  }

  void recordThinking(
      RunLease lease,
      String childId,
      String title,
      String detailSummary,
      String thinkingText,
      Long durationMs,
      Instant finishedAt) {
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null
        || !lease.runId().equals(child.runId())
        || !DelegatedTaskSupport.RUNNING.equals(child.status())) {
      return;
    }
    int stepNo = delegated.nextStepNo(childId);
    long millis = durationMs == null || durationMs < 0 ? 0L : durationMs;
    Instant startedAt = finishedAt.minusMillis(millis);
    String safeTitle =
        DelegatedTaskSupport.clipText(StringUtils.isBlank(title) ? "思考分析" : title.strip(), 200);
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(DelegatedStepKind.THINKING.getCode())
            .status(DelegatedStepStatus.COMPLETED.getCode())
            .title(safeTitle)
            .detailSummary(DelegatedTaskSupport.optionalClipped(detailSummary, 500))
            .inputJson(null)
            .outputPreview(DelegatedTaskSupport.optionalClipped(thinkingText, 4096))
            .materialId(null)
            .durationMs(millis)
            .startedAt(startedAt)
            .finishedAt(finishedAt)
            .build();
    delegated.insertStep(childId, lease.taskId(), lease.ownerId(), step);
    delegated.touchProgress(lease, childId, 0, null);
    events.appendTask(lease.ownerId(), lease.taskId(), ConversationEventKind.TASK);
  }

  void recordError(
      RunLease lease,
      String childId,
      String status,
      String title,
      String detailSummary,
      String diagnostic,
      Instant now) {
    DelegatedTaskRow child = delegated.get(lease, childId);
    if (child == null || !lease.runId().equals(child.runId())) {
      return;
    }
    insertErrorStep(
        childId, lease.taskId(), lease.ownerId(), status, title, detailSummary, diagnostic, now);
    if (delegated.touchProgress(lease, childId, 0, null) == 1) {
      events.appendTask(lease.ownerId(), lease.taskId(), ConversationEventKind.TASK);
    }
  }

  void insertErrorStep(
      String childId,
      String parentTaskId,
      String ownerId,
      String status,
      String title,
      String detailSummary,
      String diagnostic,
      Instant now) {
    int stepNo = delegated.nextStepNo(childId);
    String safeTitle =
        DelegatedTaskSupport.clipText(StringUtils.isBlank(title) ? "异常记录" : title.strip(), 200);
    DelegatedTaskStepRow step =
        DelegatedTaskStepRow.builder()
            .id(UUID.randomUUID().toString())
            .stepNo(stepNo)
            .kind(DelegatedStepKind.ERROR.getCode())
            .status(status)
            .title(safeTitle)
            .detailSummary(DelegatedTaskSupport.optionalClipped(detailSummary, 500))
            .inputJson(null)
            .outputPreview(DelegatedTaskSupport.optionalClipped(diagnostic, 500))
            .materialId(null)
            .durationMs(null)
            .startedAt(now)
            .finishedAt(now)
            .build();
    delegated.insertStep(childId, parentTaskId, ownerId, step);
  }
}
