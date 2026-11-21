package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 创建或更新技能时的附带文件输入。
 *
 * @param path 相对 POSIX 路径
 * @param content UTF-8 文本正文
 */
public record AgentSkillFileInput(
    @JsonSetter(nulls = Nulls.FAIL) String path, @JsonSetter(nulls = Nulls.FAIL) String content) {}
