package com.donts.backend.knowledge.interfaces.http.history.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 对当前已保存快照建立手工检查点，不增加正文修订。
 *
 * @param baseRevision 当前正文修订
 * @param summary      可选说明，最多2000码点，省略为空
 */
public record CheckpointRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision, String summary) {}
