package com.donts.backend.agent.application.schedule.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/** 账号下的一项计划，保留创建任务与会话入口。
 *
 * @param conversationId 所属会话标识
 * @param conversationTitle 当前会话标题
 * @param id 计划标识
 * @param createdByTaskId 创建计划的任务
 * @param instruction 到点提交的指令
 * @param type once 或 cron
 * @param runAt 单次执行时刻
 * @param cron 五段日历表达式
 * @param timeZone IANA 时区
 * @param nextRunAt 下次触发时刻
 * @param status 计划状态
 * @param pauseReason 暂停原因；非暂停状态为空
 * @param version 乐观锁修订
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
@Builder
public record AccountSchedule(
    String id,
    String conversationId,
    String conversationTitle,
    String createdByTaskId,
    String instruction,
    String type,
    Instant runAt,
    String cron,
    String timeZone,
    Instant nextRunAt,
    String status,
    String pauseReason,
    long version) {}
