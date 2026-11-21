package com.donts.backend.agent.application.skill.port;

/** 受 SSRF 防护与体积上限约束的公开 HTTPS SKILL.md 抓取端口。 */
public interface SkillUrlFetcher {
  /**
   * 规范化并抓取公开 SKILL.md 文本内容。
   *
   * @param rawUrl 用户提交的公开 HTTPS 链接或 GitHub blob 链接
   * @return 规范化后的源 URL 与抓取到的 UTF-8 文本
   */
  FetchedSkillUrl fetch(String rawUrl);

  /**
   * 抓取结果。
   *
   * @param normalizedUrl 规范化后的实际抓取 URL
   * @param content 校验通过的 UTF-8 文本内容
   */
  record FetchedSkillUrl(String normalizedUrl, String content) {}
}
