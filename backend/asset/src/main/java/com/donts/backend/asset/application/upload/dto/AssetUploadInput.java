package com.donts.backend.asset.application.upload.dto;

/**
 * 本人上传准备请求，不允许客户端选择对象键或资源标识。
 *
 * @param operationId 客户端生成的 UUID 幂等操作标识
 * @param fileName 展示文件名，不含路径或控制字符
 * @param contentType 预期媒体类型
 * @param size 预期原始字节数，允许空文件但不能为空
 * @param sha256 原始内容 SHA-256 小写十六进制摘要
 */
public record AssetUploadInput(
    String operationId, String fileName, String contentType, Long size, String sha256) {}
