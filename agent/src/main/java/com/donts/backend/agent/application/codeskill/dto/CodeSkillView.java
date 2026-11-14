package com.donts.backend.agent.application.codeskill.dto;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * @param id          技能标识
 * @param name        稳定技能名
 * @param description 用途
 * @param artifact    绑定的已发布固定版本
 * @param entrypoint  固定入口
 * @param parameters  输入说明
 * @param templateId  兼容的固定运行模板
 * @param status      active或revoked
 * @param revision    用户操作修订
 * @param updatedAt   最后确认时间
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeSkillView(
    String id,
    String name,
    String description,
    CodeArtifactRef artifact,
    String entrypoint,
    String parameters,
    String templateId,
    String status,
    long revision,
    Instant updatedAt) {}
