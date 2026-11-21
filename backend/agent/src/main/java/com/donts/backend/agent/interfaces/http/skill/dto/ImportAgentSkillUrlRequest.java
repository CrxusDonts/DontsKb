package com.donts.backend.agent.interfaces.http.skill.dto;

/**
 * 通过公开 HTTPS 链接或 GitHub 仓库导入技能的 HTTP 请求体。
 *
 * @param url GitHub 仓库地址（支持 owner/repo、tree、blob）、.zip 链接或 SKILL.md 直链
 * @param skillPath 多技能仓库中指定要安装的技能目录路径（可选，单技能源可省略）
 */
public record ImportAgentSkillUrlRequest(String url, String skillPath) {}
