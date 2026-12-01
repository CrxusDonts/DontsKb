package com.donts.backend.agent.application.schedule.dto;

import lombok.Builder;

/**
 * 计划变更命令；编辑提交完整定义。
 *
 * @param action 管理操作
 * @param expectedVersion 界面或工具读取的修订
 * @param instruction 完整新指令
 * @param type 新计划类型
 * @param runAt 新单次时刻
 * @param cron 新日历表达式
 * @param timeZone 新时区
 */
@Builder(toBuilder = true)
public record ScheduleChange(
    String action,
    Long expectedVersion,
    String instruction,
    String type,
    String runAt,
    String cron,
    String timeZone) {}
