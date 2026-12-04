package com.donts.backend.agent.infrastructure.persistence.task;

import lombok.Builder;

/**
 * 当前执行策略使用的不可变数据。
 * @param ownerId ownerId 的值
 * @param taskId taskId 的值
 * @param runId runId 的值
 * @param reservedOutput reservedOutput 的值
 * @param chargedOutput chargedOutput 的值
 * @param inputTokens inputTokens 的值
 * @param cachedTokens cachedTokens 的值
 * @param settled settled 的值
 */
@Builder
public record ModelReservationRow(
    String ownerId,
    String taskId,
    String runId,
    int reservedOutput,
    int chargedOutput,
    Integer inputTokens,
    Integer cachedTokens,
    boolean settled) {}
