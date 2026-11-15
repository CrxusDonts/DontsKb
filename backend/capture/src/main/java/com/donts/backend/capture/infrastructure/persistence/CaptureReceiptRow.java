package com.donts.backend.capture.infrastructure.persistence;

/**
 * 成功创建的数据库回执，不作为公开 DTO。
 *
 * @param requestHash  规范化请求的 SHA-256
 * @param snapshotJson 最初成功卡片的冻结存储快照
 */
public record CaptureReceiptRow(String requestHash, String snapshotJson) {}
