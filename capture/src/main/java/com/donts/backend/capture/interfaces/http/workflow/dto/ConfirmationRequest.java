package com.donts.backend.capture.interfaces.http.workflow.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;

/**
 * 只提交已有预览摘要，不允许替换标题、材料顺序或正文。
 *
 * @param digest 必填的六十四位小写 SHA-256
 */
public record ConfirmationRequest(
    @JsonProperty(value = "digest", required = true) @JsonSetter(nulls = Nulls.FAIL)
        String digest) {}
