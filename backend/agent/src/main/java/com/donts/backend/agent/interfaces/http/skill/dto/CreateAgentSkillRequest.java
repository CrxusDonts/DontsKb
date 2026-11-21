package com.donts.backend.agent.interfaces.http.skill.dto;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import java.util.List;

/**
 * 创建自定义技能的 HTTP 请求体。
 *
 * @param skillMd 完整 SKILL.md 正文
 * @param files 可选附带文件列表
 * @param enabled 可选初始启用状态
 */
public record CreateAgentSkillRequest(
    String skillMd, List<AgentSkillFileInput> files, Boolean enabled) {}
