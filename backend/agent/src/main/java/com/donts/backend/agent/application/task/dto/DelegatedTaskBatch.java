package com.donts.backend.agent.application.task.dto;

import java.util.List;

/**
 * 批量派生登记的回执。
 *
 * @param tasks 按调用参数原顺序排列的子任务
 * @param started 是否在本次调用新建了待运行的条目
 */
public record DelegatedTaskBatch(List<DelegatedTaskView> tasks, boolean started) {
  public DelegatedTaskBatch {
    tasks = List.copyOf(tasks);
  }
}
