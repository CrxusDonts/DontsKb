package com.donts.backend.capture.domain.preview.model;

/**
 * 仅来源网页实际声明的可选文字，不生成摘要、不读取远程图片。
 *
 * @param title        原站标题或null
 * @param description  原站摘要或null
 * @param siteName     原站站点名或null
 * @param canonicalUrl 经协议校验的声明规范URL或null
 */
public record WebMetadata(String title, String description, String siteName, String canonicalUrl) {}
