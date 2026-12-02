package com.donts.backend.agent.application.schedule.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/** 一次已投递的运行，由触发时指令、唯一任务及其当前权威状态组成。
 *
 * @param scheduleId 原计划标识
 * @param createdByTaskId 创建该计划的任务标识
 * @param conversationId 运行所属会话
 * @param conversationTitle 当前会话标题
 * @param taskId 本次投递生成的唯一任务标识
 * @param scheduledFor 此次计划触发时刻
 * @param instruction 实际投递的原始指令
 * @param status 投递生成的任务状态
 * @param resultSummary 已交付答复的摘录或阻塞原因
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
@Builder
public record ScheduleRun(
    String scheduleId,
    String createdByTaskId,
    String conversationId,
    String conversationTitle,
    String taskId,
    Instant scheduledFor,
    String instruction,
    String status,
    String resultSummary) {}
