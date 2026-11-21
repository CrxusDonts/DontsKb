package com.donts.backend.agent.application.skill.dto;

/**
 * 创建或更新技能时的附带文件输入。
 *
 * @param path 相对 POSIX 路径
 * @param content UTF-8 文本正文
 */
public record AgentSkillFileInput(String path, String content) {}
