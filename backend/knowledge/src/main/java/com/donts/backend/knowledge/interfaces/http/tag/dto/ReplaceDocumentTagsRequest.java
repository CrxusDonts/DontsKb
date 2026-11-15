package com.donts.backend.knowledge.interfaces.http.tag.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * 替换整篇文档的标签集合，空数组表示清空。
 *
 * @param tagIds 必须提供数组且不能为 null；可为空，最多 20 个唯一标签标识，数组项不能为 null
 */
public record ReplaceDocumentTagsRequest(
    @JsonProperty(value = "tagIds", required = true) List<String> tagIds) {}
