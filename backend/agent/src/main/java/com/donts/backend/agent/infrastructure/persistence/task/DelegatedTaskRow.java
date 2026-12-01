package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import lombok.Builder;

/**
 * 派生任务存储投影。
 *
 * @param id 派生任务标识
 * @param goal 分工目标
 * @param status 当前状态
 * @param summary 结果摘要
 * @param fingerprint 精确分工与上下文摘要
 * @param runId 初始化该分工的父运行标识
 */
@Builder
public record DelegatedTaskRow(
    String id, String goal, String status, String summary, String fingerprint, String runId) {
  DelegatedTaskView view() {
    return new DelegatedTaskView(id, goal, status, summary);
  }
}
