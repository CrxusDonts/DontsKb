package com.donts.backend.knowledge.interfaces.http.exchange.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 待检查的 Markdown，不在预览入口持久化或自动提交文档。
 *
 * @param markdown 必填非 null，可为空，最多 262144 个 UTF-16 单元；codec 拒绝 NUL 与孤立 surrogate
 */
public record MarkdownPreviewRequest(
    @JsonProperty(value = "markdown", required = true) @JsonSetter(nulls = Nulls.FAIL)
        String markdown) {}
