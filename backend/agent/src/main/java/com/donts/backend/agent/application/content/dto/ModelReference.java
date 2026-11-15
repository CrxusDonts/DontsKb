package com.donts.backend.agent.application.content.dto;

import lombok.Builder;

/**
 * 持久化的模型引用；引用本身不授予访问权。
 * @param ref 不透明引用
 * @param kind 对象种类
 * @param ownerId 所属用户
 * @param taskId 所属任务
 * @param goalRevision 目标修订
 * @param objectId 对象身份
 * @param version 精确版本
 * @param digest 内容摘要
 */
@Builder(toBuilder = true)
public record ModelReference(
    String ref,
    String kind,
    String ownerId,
    String taskId,
    long goalRevision,
    String objectId,
    int version,
    String digest) {
  public ModelReference {
    if (ref == null
        || ref.isBlank()
        || kind == null
        || kind.isBlank()
        || ownerId == null
        || ownerId.isBlank()
        || taskId == null
        || taskId.isBlank()
        || goalRevision < 1
        || objectId == null
        || objectId.isBlank()
        || version < 1
        || digest == null
        || digest.isBlank()) {
      throw new IllegalArgumentException("Invalid model reference");
    }
  }
}
