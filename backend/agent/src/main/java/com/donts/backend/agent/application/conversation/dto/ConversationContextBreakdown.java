package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 会话上下文各组成部分的 token 占用拆解明细。
 *
 * @param systemAndTools 系统提示词与标准工具定义的常驻基准 token 占用
 * @param compactionSummary 生效的会话级压缩交接摘要 token 占用
 * @param history 当前历史窗口内保留的近期对话与旧轮稀疏摘要 token 占用
 * @param workingSet 会话工作引用摘要与活动任务材料元数据 token 占用
 * @param currentTask 当前活动任务的在途上下文 token 占用
 */
@Builder
public record ConversationContextBreakdown(
    int systemAndTools, int compactionSummary, int history, int workingSet, int currentTask) {}
