package com.donts.backend.agent.interfaces.http.skill.dto;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import java.util.List;

/**
 * 更新自定义技能的 HTTP 请求体。
 *
 * @param baseRevision 乐观锁期望修订号
 * @param skillMd 新的 SKILL.md 正文
 * @param files 新的附带文件列表
 * @param enabled 可选启用状态
 */
public record UpdateAgentSkillRequest(
    Long baseRevision, String skillMd, List<AgentSkillFileInput> files, Boolean enabled) {}
