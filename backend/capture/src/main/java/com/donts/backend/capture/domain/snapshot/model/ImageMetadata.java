package com.donts.backend.capture.domain.snapshot.model;

/**
 * 魔数校验并解码后的真实图片元信息。
 *
 * @param mediaType 规范化白名单图片 MIME 类型
 * @param extension 安全文件名后缀（png / jpg / gif / webp / avif）
 * @param width     图片像素宽度（大于 0）
 * @param height    图片像素高度（大于 0）
 */
public record ImageMetadata(String mediaType, String extension, int width, int height) {}
