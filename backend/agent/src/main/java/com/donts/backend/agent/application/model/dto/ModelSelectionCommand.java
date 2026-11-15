package com.donts.backend.agent.application.model.dto;

/**
 * 修改会话选择的幂等操作。
 *
 * @param operationId 幂等操作
 * @param baseSelectionRevision 基础选择修订
 * @param selection 确认选择
 */
public record ModelSelectionCommand(
    String operationId, Long baseSelectionRevision, ModelSelection selection) {}
