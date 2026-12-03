package com.donts.backend.agent.interfaces.http.conversation.dto;

/**
 * 切换会话审批模式的 HTTP 请求体。
 *
 * @param approvalMode 目标审批模式（default | bypass）
 */
public record UpdateApprovalModeRequest(String approvalMode) {}
