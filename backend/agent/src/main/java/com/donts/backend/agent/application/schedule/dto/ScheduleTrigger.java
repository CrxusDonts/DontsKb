package com.donts.backend.agent.application.schedule.dto;

import java.time.Instant;

/**
 * 投递账本记录的计划运行。
 *
 * @param scheduleId 触发本次运行的计划
 * @param createdByTaskId 创建计划的任务，可定位原会话回执
 * @param scheduledFor 此次投递对应的计划时刻
 * @param instruction 任务准入时的指令快照
 */
public record ScheduleTrigger(
    String scheduleId, String createdByTaskId, Instant scheduledFor, String instruction) {}
