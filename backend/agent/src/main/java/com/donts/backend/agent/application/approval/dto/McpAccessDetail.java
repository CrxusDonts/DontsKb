package com.donts.backend.agent.application.approval.dto;

/**
 * 仅供用户阅读的连接访问申请。建议资源是模型提示，批准范围由用户通过专门操作确认。
 *
 * @param service 连接类型提示
 * @param reason 本任务请求连接的原因
 * @param suggestedResource 供用户核对的建议资源
 */
public record McpAccessDetail(String service, String reason, String suggestedResource) {}
