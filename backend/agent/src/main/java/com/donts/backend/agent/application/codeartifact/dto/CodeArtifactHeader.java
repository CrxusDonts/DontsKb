package com.donts.backend.agent.application.codeartifact.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * @param id            独立作品
 * @param ownerId       可信归属
 * @param title         最新标题
 * @param latestVersion 最近正式版本，0为未发布
 * @param nextVersion   已分配版本，包含未发布空号
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactHeader(
    String id, String ownerId, String title, int latestVersion, int nextVersion) {}
