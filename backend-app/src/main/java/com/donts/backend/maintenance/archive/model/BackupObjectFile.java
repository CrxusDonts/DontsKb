package com.donts.backend.maintenance.archive.model;

/**
 * @param key         原始对象键，仅出现在私有归档中
 * @param file        固定编号文件名
 * @param size        实际字节长度
 * @param sha256      原始字节摘要
 * @param contentType 原始媒体类型
 */
public record BackupObjectFile(
    String key, String file, long size, String sha256, String contentType) {}
