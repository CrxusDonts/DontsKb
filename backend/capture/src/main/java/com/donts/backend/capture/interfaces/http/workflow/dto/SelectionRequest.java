package com.donts.backend.capture.interfaces.http.workflow.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 一张材料的显式修订。
 *
 * @param id           必填完整卡片标识
 * @param baseRevision 必填当前卡片修订，至少为一
 */
public record SelectionRequest(
    @JsonProperty(value = "id", required = true) @JsonSetter(nulls = Nulls.FAIL) String id,
    @JsonProperty(value = "baseRevision", required = true) long baseRevision) {}
