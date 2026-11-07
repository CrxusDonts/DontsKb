package com.donts.backend.publishing.interfaces.http.tag.dto;

import com.donts.backend.publishing.domain.model.PostMetadata.BlogTag;
import com.donts.backend.publishing.domain.tag.model.TagChange;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * @param slug 原路径
 * @param replacement 替代标签，显式null删除，不能遗漏
 * @param posts 明确受影响文章及读取修订
 */
public record ChangeInput(
    String slug,
    @JsonProperty(required = true) BlogTag replacement,
    List<TagChange.PostRevision> posts) {}
