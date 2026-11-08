package com.donts.backend.knowledge.interfaces.http.document.dto;

import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 整篇保存输入，未知字段拒绝，防止忽略错误的归属或内容参数。
 *
 * @param baseRevision 用户开始编辑时的修订号
 * @param title        新标题
 * @param content      新正文
 */
public record SaveDocumentRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision,
    String title,
    DocumentContent content) {}
