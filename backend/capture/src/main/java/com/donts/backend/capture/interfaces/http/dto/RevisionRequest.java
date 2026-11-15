package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 单篇生命周期操作，必须基于当前卡片修订。
 *
 * @param baseRevision 必填整数，至少为一
 */
public record RevisionRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision) {}
