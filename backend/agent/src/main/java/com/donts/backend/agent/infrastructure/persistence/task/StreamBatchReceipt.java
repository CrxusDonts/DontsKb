package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 写入 {@code agent_idempotency_operations}（{@code scope='stream_batch'}）的强类型批次载荷。
 *
 * @param taskId 所属任务标识
 * @param goalRevision 所属目标修订号
 * @param ordinal 本次运行内的单调批次序号
 */
public record StreamBatchReceipt(String taskId, long goalRevision, long ordinal) {}
