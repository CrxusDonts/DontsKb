package com.donts.backend.agent.interfaces.http.memory.dto;

/**
 * 个人记忆纠正、清空或撤销的幂等输入。
 *
 * @param operationId          本次记忆变更的 UUID 幂等标识
 * @param baseRevision         纠正和单项撤销时必填的当前修订；清空时不使用
 * @param content              新记忆内容，纠正时使用，撤销或清空时可为空
 */
public record MemoryMutation(String operationId, Long baseRevision, String content) {}
