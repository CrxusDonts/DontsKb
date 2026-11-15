package com.donts.backend.knowledge.interfaces.http.attachment.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 绑定已经上传且属于当前账号的附件，不接受桶、对象键或自报归属。
 *
 * @param assetId 必须显式提供的非空附件标识
 */
public record BindAttachmentRequest(
    @JsonProperty(value = "assetId", required = true) String assetId) {}
