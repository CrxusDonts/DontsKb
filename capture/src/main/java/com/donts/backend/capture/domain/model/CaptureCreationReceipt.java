package com.donts.backend.capture.domain.model;

/**
 * 成功创建时冻结的原始结果，之后的编辑和回收不会改变幂等重放。
 *
 * @param requestHash 规范化创建输入的 SHA-256
 * @param capture     成功创建的初始卡片快照
 */
public record CaptureCreationReceipt(String requestHash, Capture capture) {}
