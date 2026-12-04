package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import java.time.Instant;
import lombok.Builder;

/**
 * 派生子任务轨迹步骤持久化行投影；字段顺序与 {@link DelegatedTaskMapper#STEP_COLUMNS} 严格一致。
 *
 * @param id 步骤 UUID 标识
 * @param stepNo 子任务内单调递增步骤序号
 * @param kind 步骤类别编码
 * @param status 步骤状态编码
 * @param title 步骤可读标题
 * @param detailSummary 脱敏单行摘要，可为空
 * @param inputJson 脱敏工具入参 JSON，可为空
 * @param outputPreview 脱敏思考正文、工具输出预览或错误诊断，可为空
 * @param materialId 关联冻结材料 UUID，可为空
 * @param durationMs 步骤执行耗时（毫秒），可为空
 * @param startedAt 步骤开始时刻
 * @param finishedAt 步骤结束时刻，可为空
 */
@Builder
public record DelegatedTaskStepRow(
    String id,
    int stepNo,
    String kind,
    String status,
    String title,
    String detailSummary,
    String inputJson,
    String outputPreview,
    String materialId,
    Long durationMs,
    Instant startedAt,
    Instant finishedAt) {

  /**
   * 映射为公开详情接口使用的轨迹步骤视图。
   *
   * @return 轨迹步骤视图
   */
  DelegatedTaskStepView view() {
    return DelegatedTaskStepView.builder()
        .id(id)
        .stepNo(stepNo)
        .kind(kind)
        .status(status)
        .title(title)
        .detailSummary(detailSummary)
        .inputJson(inputJson)
        .outputPreview(outputPreview)
        .materialId(materialId)
        .durationMs(durationMs)
        .startedAt(startedAt)
        .finishedAt(finishedAt)
        .build();
  }
}
