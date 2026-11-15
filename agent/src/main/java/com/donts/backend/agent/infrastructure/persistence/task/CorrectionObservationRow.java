package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 当前执行策略使用的不可变数据。
 * @param sourceHash sourceHash 的值
 * @param diagnosticsHash diagnosticsHash 的值
 * @param consecutive consecutive 的值
 */
public record CorrectionObservationRow(
    String sourceHash, String diagnosticsHash, int consecutive) {}
