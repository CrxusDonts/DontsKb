package com.donts.backend.capture.domain.model;

/**
 * 收集卡片幂等创建回执。
 *
 * @param requestHash 规范化请求指纹（64 位小写十六进制 SHA-256）
 * @param captureId   已创建的收集卡片标识
 */
public record CaptureCreationReceipt(String requestHash, String captureId) {}
