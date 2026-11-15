package com.donts.backend.maintenance.archive.model;

/**
 * @param size   元数据记录的原始字节长度
 * @param sha256 元数据记录的不可变字节摘要
 */
public record ExpectedBackupObject(long size, String sha256) {}
