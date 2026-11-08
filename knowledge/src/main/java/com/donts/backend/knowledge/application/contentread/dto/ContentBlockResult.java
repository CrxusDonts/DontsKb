package com.donts.backend.knowledge.application.contentread.dto;

import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 可定位块的完整原生子树，仅返回一次子树，不再附加重复后代集合。
 *
 * @param documentId    已通过归属校验的文档标识
 * @param revision      当前正文修订号
 * @param schemaVersion 原生正文协议版本，当前为4
 * @param parentBlockId 直接父块标识，顶层块显式为null
 * @param node          完整类型化原生节点，保留属性、marks、资源与全部后代
 */
public record ContentBlockResult(
    String documentId,
    long revision,
    int schemaVersion,
    @JsonInclude(JsonInclude.Include.ALWAYS) String parentBlockId,
    EditorNode node) {}
