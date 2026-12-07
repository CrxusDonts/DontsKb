package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 任务在当前预算周期内生效的硬性执行上限，供预算扣减与租约续期 SQL 以参数形式显式传入。
 *
 * @param modelRequests 单预算周期允许的最大模型请求次数
 * @param toolCalls 单预算周期允许的最大工具调用次数
 * @param activeMillis 单预算周期允许的最大活跃执行时长（毫秒）
 */
public record TaskBudgetLimits(int modelRequests, int toolCalls, long activeMillis) {}
