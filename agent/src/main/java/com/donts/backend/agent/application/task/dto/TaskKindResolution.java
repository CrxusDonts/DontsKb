package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.domain.task.model.TaskKind;

/**
 * 一次模型判断经确定性约束校验后的结果，不代表写入授权。
 *
 * @param kind 具体任务类型，不能为 auto
 * @param reason 判断或回退理由，最多200个Unicode码点
 * @param fallback 是否使用确定性回退
 */
public record TaskKindResolution(String kind, String reason, boolean fallback) {
  public TaskKindResolution {
    TaskKind.requireResolved(kind);
    if (reason == null || reason.isBlank() || reason.codePointCount(0, reason.length()) > 200) {
      throw new IllegalArgumentException("Invalid task kind reason");
    }
  }
}
