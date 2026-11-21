package com.donts.backend.agent.application.skill.dto;

/**
 * 技能附带文件摘要（不含正文内容）。
 *
 * @param path 相对 POSIX 路径
 * @param size UTF-8 字节长度
 * @param sha256 小写十六进制 SHA-256 摘要
 */
public record AgentSkillFileSummary(String path, long size, String sha256) {}
