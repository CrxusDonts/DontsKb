package com.donts.backend.agent.infrastructure.persistence.skill;

/**
 * 内置技能偏好覆盖行映射。
 *
 * @param skillId 内置技能稳定标识
 * @param enabled 当前账号是否启用
 */
public record AgentSkillPreferenceRow(String skillId, boolean enabled) {}
