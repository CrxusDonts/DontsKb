package com.donts.backend.knowledge.application.contentedit.dto;

import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;

/**
 * 编译后唯一候选，提交与预览共用。
 *
 * @param title   已归一化标题
 * @param content 完整原生候选
 * @param preview 有界摘要
 */
public record CompiledContentEdit(
    String title, DocumentContent content, ContentEditPreview preview) {}
