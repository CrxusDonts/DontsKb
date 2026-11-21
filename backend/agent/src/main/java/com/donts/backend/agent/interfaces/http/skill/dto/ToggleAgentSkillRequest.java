package com.donts.backend.agent.interfaces.http.skill.dto;

/**
 * 切换技能启用状态的 HTTP 请求体。
 *
 * @param enabled 是否启用
 */
public record ToggleAgentSkillRequest(Boolean enabled) {}
