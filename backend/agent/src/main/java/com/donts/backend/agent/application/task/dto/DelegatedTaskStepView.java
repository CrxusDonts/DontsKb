package com.donts.backend.agent.application.task.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.time.Instant;
import lombok.Builder;

/**
 * 派生子任务单条执行轨迹步骤，与公开 OpenAPI {@code AgentDelegatedTaskStep} 对齐。
 *
 * @param id 步骤稳定 UUID 标识
 * @param stepNo 子任务内单调递增的步骤序号，从 1 开始
 * @param kind 步骤类别：thinking、tool_call 或 error
 * @param status 步骤状态：running、completed、failed 或 cancelled
 * @param title 步骤可读标题
 * @param detailSummary 脱敏单行摘要说明，可为空
 * @param inputJson 脱敏后的工具入参 JSON，非工具步骤或空参数时可为空
 * @param outputPreview 脱敏后的思考正文、工具输出预览或错误诊断，可为空
 * @param materialId 若该步骤读取了冻结材料则关联其材料 UUID，否则为空
 * @param durationMs 步骤执行耗时（毫秒），运行中为空
 * @param startedAt 步骤开始时刻（UTC）
 * @param finishedAt 步骤结束时刻（UTC），运行中为空
 */
@Builder
@JsonInclude(Include.ALWAYS)
public record DelegatedTaskStepView(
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
    Instant finishedAt) {}
