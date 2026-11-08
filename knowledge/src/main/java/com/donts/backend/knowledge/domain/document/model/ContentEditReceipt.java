package com.donts.backend.knowledge.domain.document.model;

/**
 * 同一文档操作的持久确认。
 *
 * @param requestHash 完整计划的规范化摘要
 * @param digest      原候选一致性摘要
 * @param result      首次成功的有界结果
 */
public record ContentEditReceipt(String requestHash, String digest, ContentEditResult result) {}
