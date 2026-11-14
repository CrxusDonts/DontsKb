package com.donts.backend.agent.application.conversation.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * 具体任务或提案的只读定位信息；审批仍须读取当前提案与正式授权。
 *
 * @param kind       入口类型
 * @param taskId     任务ID
 * @param proposalId 审批提案ID；任务入口为空
 * @param title      事项标题
 * @param status     当前事项状态
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ConversationAttention(
    ConversationAttentionKind kind,
    String taskId,
    String proposalId,
    String title,
    String status) {}
