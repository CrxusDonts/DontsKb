package com.donts.backend.knowledge.interfaces.http.tag.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 标签名称输入，未知字段由统一 JSON 配置拒绝。
 *
 * @param name 必填名称，strip 后为 1–50 个 Unicode 码点
 */
public record TagNameRequest(@JsonProperty(value = "name", required = true) String name) {}
