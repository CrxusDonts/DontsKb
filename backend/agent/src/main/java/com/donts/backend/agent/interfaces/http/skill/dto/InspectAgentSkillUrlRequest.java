package com.donts.backend.agent.interfaces.http.skill.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 解析公开链接或 GitHub 仓库内技能列表的 HTTP 请求体。
 *
 * @param url GitHub 仓库地址（支持 owner/repo、tree、blob）、.zip 链接或 SKILL.md 直链
 */
public record InspectAgentSkillUrlRequest(@JsonSetter(nulls = Nulls.FAIL) String url) {}
