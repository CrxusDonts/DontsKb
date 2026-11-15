package com.donts.backend.agent.application.material.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 不可变执行结果的内部存储记录。
 * @param ref 结果引用
 * @param ownerId 归属账号
 * @param taskId 所属任务
 * @param goalRevision 目标修订
 * @param callId 原调用标识
 * @param sha256 内容完整性摘要
 * @param byteLength 原始字节长度
 * @param inlineBytes 数据库存储的原始字节
 * @param temporaryId 私有临时对象标识
 * @param expiresAt 过期时刻
 * @param chunkHashes 固定分块摘要 JSON
 */
@Builder(toBuilder = true)
public record StoredExecutionResult(
    String ref,
    String ownerId,
    String taskId,
    long goalRevision,
    String callId,
    String sha256,
    int byteLength,
    byte[] inlineBytes,
    String temporaryId,
    Instant expiresAt,
    String chunkHashes) {
  public StoredExecutionResult {
    inlineBytes = inlineBytes == null ? null : inlineBytes.clone();
  }

  @Override
  public byte[] inlineBytes() {
    return inlineBytes == null ? null : inlineBytes.clone();
  }
}
