package com.donts.backend.maintenance.archive.model;

/**
 * @param file   归档内固定相对文件名
 * @param size   实际字节长度
 * @param sha256 SHA256小写摘要
 */
public record BackupFileDigest(String file, long size, String sha256) {}
