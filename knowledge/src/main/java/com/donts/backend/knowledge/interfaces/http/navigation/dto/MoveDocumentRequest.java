package com.donts.backend.knowledge.interfaces.http.navigation.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 页面组织输入，不包含正文修订，未知字段和宽松类型转换均拒绝。
 *
 * @param parentId 目标父文档，null 或缺省表示根节点
 * @param position 目标同级位置，从零开始，必须显式提供非负整数
 */
public record MoveDocumentRequest(
    String parentId, @JsonProperty(value = "position", required = true) int position) {}
