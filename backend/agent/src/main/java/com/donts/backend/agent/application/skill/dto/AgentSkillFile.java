package com.donts.backend.agent.application.skill.dto;

/**
 * 技能附带文件完整内容。
 *
 * @param path 相对 POSIX 路径
 * @param content UTF-8 文本正文
 * @param size UTF-8 字节长度
 * @param sha256 小写十六进制 SHA-256 摘要
 */
public record AgentSkillFile(String path, String content, long size, String sha256) {
  /** 转为不含正文的文件摘要。 */
  public AgentSkillFileSummary summary() {
    return new AgentSkillFileSummary(path, size, sha256);
  }
}
