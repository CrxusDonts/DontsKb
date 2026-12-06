package com.donts.backend.agent.application.skill.dto;

import java.util.List;

/**
 * 更新自定义技能的应用命令（带乐观锁修订号与附带文件增量变更）。
 *
 * @param baseRevision 期望的当前修订号
 * @param skillMd 新的完整 SKILL.md 文本
 * @param enabled 可选启用状态（null 表示保持不变）
 * @param fileUpserts 可选增量新增或覆盖的附带文件列表（null 或空表示不新增/修改）
 * @param fileDeletes 可选增量删除的附带文件相对路径列表（null 或空表示不删除）
 */
public record UpdateAgentSkillCommand(
    long baseRevision,
    String skillMd,
    Boolean enabled,
    List<AgentSkillFileInput> fileUpserts,
    List<String> fileDeletes) {}
