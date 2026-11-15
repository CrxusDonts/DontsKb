package com.donts.backend.asset.domain.model;

/**
 * 对象存储实际报告的原始元数据，由应用层与准备票据比较。
 *
 * @param size 对象实际原始字节数
 * @param contentType 对象实际媒体类型
 */
public record UploadedObject(long size, String contentType) {}
