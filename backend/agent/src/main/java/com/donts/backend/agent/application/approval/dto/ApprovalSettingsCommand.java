package com.donts.backend.agent.application.approval.dto;

/**
 * 更新账号默认审批模式的幂等命令。
 *
 * @param operationId 客户端生成的 UUID 幂等操作标识
 * @param baseRevision 预期的配置修订号
 * @param defaultMode 目标默认审批模式（default | bypass）
 */
public record ApprovalSettingsCommand(String operationId, Long baseRevision, String defaultMode) {}
