package com.donts.backend.agent.application.model.dto;

import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import lombok.Builder;

/**
 * 已提交预算预留的不可变单次派发绑定。
 *
 * @param requestId 单次请求标识
 * @param ownerId 账号身份
 * @param taskId 任务身份
 * @param runId 运行身份
 * @param selectionRevision 会话选择修订
 * @param model 确定的模型版本
 * @param options 本次模型选项
 * @param contextSource 私有上下文来源代际，不含凭据
 * @param remaining 预留前剩余额度
 * @param dispatchAllowed 首次预留允许派发，回执重放禁止派发
 */
@Builder(toBuilder = true)
public record ModelRequestBinding(
    String requestId,
    String ownerId,
    String taskId,
    String runId,
    long selectionRevision,
    ModelView model,
    ModelExecutionOptions options,
    String contextSource,
    ExecutionBudgetRemaining remaining,
    boolean dispatchAllowed) {}
