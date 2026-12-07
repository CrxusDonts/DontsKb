package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 解析任务预算上限所需的轻量属性投影（仅读取 {@code agent_tasks} 的 {@code attributes} 与 {@code budget_epoch}）。
 *
 * @param attributesJson 任务扩展属性 JSON 文本，可为空
 * @param budgetEpoch 当前预算周期序号
 */
public record TaskBudgetPolicyRow(String attributesJson, int budgetEpoch) {}
