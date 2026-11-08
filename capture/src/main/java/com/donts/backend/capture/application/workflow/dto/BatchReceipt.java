package com.donts.backend.capture.application.workflow.dto;

import java.util.List;

/**
 * 成功批处理的冻结回执，卡片后续变化不会改写它。
 *
 * @param clientOperationId 本次操作号
 * @param action            已完成动作的稳定编码
 * @param items             按用户选择顺序的成功结果
 */
public record BatchReceipt(String clientOperationId, String action, List<CaptureChange> items) {
  public BatchReceipt {
    items = List.copyOf(items);
  }
}
