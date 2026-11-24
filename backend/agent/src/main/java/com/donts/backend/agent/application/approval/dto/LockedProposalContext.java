package com.donts.backend.agent.application.approval.dto;

import lombok.Builder;

/**
 * 在会话行锁内读取的提案与任务权威上下文，供应用层 ProposalDecisions 执行业务校验与写入编排。
 *
 * @param proposal 锁定并重读后的提案公开摘要
 * @param content 在存储边界完成一次性解码的强类型提案内容
 * @param conversationId 所属会话标识
 * @param taskStatus 所属任务当前状态编码
 * @param taskSessionDigest 发起或控制任务绑定的设备会话摘要
 * @param taskGoalRevision 所属任务当前目标修订号
 * @param workflowBacked 是否属于固定文档工作流驱动的任务
 * @param rawBody 校验摘要通过的原始提案载荷文本
 */
@Builder(toBuilder = true)
public record LockedProposalContext(
    ProposalSummary proposal,
    ProposalContent content,
    String conversationId,
    String taskStatus,
    String taskSessionDigest,
    long taskGoalRevision,
    boolean workflowBacked,
    String rawBody) {}
