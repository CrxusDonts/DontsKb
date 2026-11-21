package com.donts.backend.agent.interfaces.http.skill.dto;

/**
 * 通过公开 HTTPS 链接导入技能的 HTTP 请求体。
 *
 * @param url 公开 HTTPS SKILL.md 链接或 GitHub blob 链接
 */
public record ImportAgentSkillUrlRequest(String url) {}
