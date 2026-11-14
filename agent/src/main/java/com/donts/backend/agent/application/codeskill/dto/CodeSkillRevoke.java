package com.donts.backend.agent.application.codeskill.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * @param operationId  显式撤销操作
 * @param baseRevision 已查看的技能修订
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeSkillRevoke(String operationId, long baseRevision) {}
