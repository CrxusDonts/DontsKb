package com.donts.backend.agent.application.memory.dto;

/**
 * 账号级个人记忆开关与修订号。
 *
 * @param enabled  是否允许本账号记忆参与后续模型上下文
 * @param revision 当前资源修订号
 */
public record MemorySettings(boolean enabled, long revision) {}
