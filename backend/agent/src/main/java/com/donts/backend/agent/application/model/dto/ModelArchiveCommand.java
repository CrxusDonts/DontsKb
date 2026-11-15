package com.donts.backend.agent.application.model.dto;

/**
 * 归档及必要时原子选择替代默认。
 *
 * @param operationId 幂等操作
 * @param baseRevision 配置修订
 * @param catalogRevision 目录修订
 * @param replacement 可选替代默认
 */
public record ModelArchiveCommand(
    String operationId, Long baseRevision, Long catalogRevision, ModelSelection replacement) {}
