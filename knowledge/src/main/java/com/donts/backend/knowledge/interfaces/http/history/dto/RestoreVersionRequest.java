package com.donts.backend.knowledge.interfaces.http.history.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 恢复快照时的并发保护输入，成功后生成新的当前修订。
 *
 * @param baseRevision 调用方已读取的当前文档修订号，必填且至少为1
 */
public record RestoreVersionRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision) {}
