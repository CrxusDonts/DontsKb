package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.TaskView;
import java.time.Instant;
import lombok.Builder;

/**
 * 仅从 {@code agent_tasks} 单表投影的轻量任务行，用于实时计算会话上下文窗口占用而不触发多表关联。
 *
 * @param id 任务标识
 * @param goal 任务目标正文
 * @param goalRevision 当前目标修订号
 * @param status 任务状态编码
 * @param answer 任务完成答复正文，未完成时可为空
 * @param blocker 阻塞原因编码，未阻塞时可为空
 * @param queueDisposition 排队处置标记，普通任务可为空
 * @param supersededByTaskId 被修改重跑替代后的新任务标识，未替换时为空
 * @param createdAt 任务创建时刻
 */
@Builder
public record TaskContextRow(
    String id,
    String goal,
    long goalRevision,
    String status,
    String answer,
    String blocker,
    String queueDisposition,
    String supersededByTaskId,
    Instant createdAt) {
  /**
   * 转为仅供上下文计量与历史窗口裁剪使用的轻量 {@link TaskView}。
   *
   * @return 轻量任务视图
   */
  public TaskView toView() {
    return TaskView.builder()
        .id(id)
        .goal(goal)
        .goalRevision(goalRevision)
        .status(status)
        .answer(answer)
        .blocker(blocker)
        .queueDisposition(queueDisposition)
        .supersededByTaskId(supersededByTaskId)
        .createdAt(createdAt)
        .build();
  }
}
