package com.donts.backend.agent.interfaces.http.memory.dto;

/**
 * 更新个人记忆启用状态的并发保护输入。
 *
 * @param operationId  本次设置变更的 UUID 幂等标识
 * @param baseRevision 调用方已读取的设置修订号
 * @param enabled      是否允许后续模型请求读取当前个人记忆
 */
public record MemorySettingsMutation(String operationId, long baseRevision, boolean enabled) {}
