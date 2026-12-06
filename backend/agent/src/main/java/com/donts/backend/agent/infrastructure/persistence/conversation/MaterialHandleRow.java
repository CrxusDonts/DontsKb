package com.donts.backend.agent.infrastructure.persistence.conversation;

/**
 * 会话内材料短句柄与真实材料 UUID 的轻量映射投影。
 *
 * @param handle 会话级短句柄（如 {@code m1}）
 * @param materialId 冻结材料 UUID
 */
public record MaterialHandleRow(String handle, String materialId) {}
