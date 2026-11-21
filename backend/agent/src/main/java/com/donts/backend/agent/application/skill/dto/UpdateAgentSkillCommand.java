package com.donts.backend.agent.application.skill.dto;

import java.util.List;

/**
 * 更新自定义技能的应用命令（带乐观锁修订号）。
 *
 * @param baseRevision 期望的当前修订号
 * @param skillMd 新的完整 SKILL.md 文本
 * @param files 新的附带文件列表（null 等价于空列表）
 * @param enabled 可选启用状态（null 表示保持不变）
 */
public record UpdateAgentSkillCommand(
    long baseRevision, String skillMd, List<AgentSkillFileInput> files, Boolean enabled) {}
