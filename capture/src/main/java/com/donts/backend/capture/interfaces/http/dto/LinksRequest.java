package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;

/**
 * 整集合替换页面关系，空数组明确解除全部关联。
 *
 * @param baseRevision 必填卡片修订
 * @param documentIds  必填非 null 数组，至多五十个且不重复
 */
public record LinksRequest(
    @JsonProperty(value = "baseRevision", required = true) long baseRevision,
    @JsonProperty(value = "documentIds", required = true)
        @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
        List<String> documentIds) {}
