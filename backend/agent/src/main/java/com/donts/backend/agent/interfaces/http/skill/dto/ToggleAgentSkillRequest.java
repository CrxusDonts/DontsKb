package com.donts.backend.agent.interfaces.http.skill.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 切换技能启用状态的 HTTP 请求体。
 *
 * @param enabled 是否启用
 */
public record ToggleAgentSkillRequest(@JsonSetter(nulls = Nulls.FAIL) Boolean enabled) {}
