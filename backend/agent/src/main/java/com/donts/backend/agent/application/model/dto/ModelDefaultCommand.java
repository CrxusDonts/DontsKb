package com.donts.backend.agent.application.model.dto;

/**
 * 独立的默认模型 CAS 操作。
 *
 * @param operationId 幂等操作
 * @param catalogRevision 目录修订
 * @param selection 确认选择
 */
public record ModelDefaultCommand(
    String operationId, Long catalogRevision, ModelSelection selection) {}
