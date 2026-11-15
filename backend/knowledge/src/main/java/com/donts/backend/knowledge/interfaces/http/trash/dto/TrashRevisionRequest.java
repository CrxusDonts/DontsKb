package com.donts.backend.knowledge.interfaces.http.trash.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 删除或恢复的并发保护输入。
 *
 * @param baseRevision 调用方已读取的当前文档修订，必填整数且至少为1
 */
public record TrashRevisionRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision) {}
