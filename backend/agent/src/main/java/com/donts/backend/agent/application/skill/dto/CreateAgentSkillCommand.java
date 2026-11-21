package com.donts.backend.agent.application.skill.dto;

import java.util.List;

/**
 * 创建自定义技能的应用命令。
 *
 * @param skillMd 完整 SKILL.md 文本
 * @param files 可选附带文件列表
 * @param enabled 可选初始启用状态（缺省为 true）
 */
public record CreateAgentSkillCommand(
    String skillMd, List<AgentSkillFileInput> files, Boolean enabled) {}
