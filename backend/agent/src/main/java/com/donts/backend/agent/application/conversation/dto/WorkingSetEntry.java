package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/** 冻结事实；资源标识不是授权或当前修订。
 * @param kind 事实类型
 * @param objectId 事实身份
 * @param title 标题或摘要
 * @param revision 读取或作品版本
 * @param taskId 来源任务
 * @param goalRevision 来源目标修订
 * @param status 真实状态
 * @param reason 已记录原因
 * @param materialId 冻结材料
 * @param receiptId 正式回执
 * @param proposalKind 提案业务种类
 * @param targetId 提案目标
 * @param touchedAt 最后触达时间
 */
@Builder
public record WorkingSetEntry(
    String kind,
    String objectId,
    String title,
    Long revision,
    String taskId,
    long goalRevision,
    String status,
    String reason,
    String materialId,
    String receiptId,
    String proposalKind,
    String targetId,
    java.time.Instant touchedAt) {
  public WorkingSetEntry {
    if (kind == null
        || kind.isBlank()
        || objectId == null
        || objectId.isBlank()
        || taskId == null
        || taskId.isBlank()
        || goalRevision < 0) {
      throw new IllegalArgumentException("工作集事实缺少来源或对象身份");
    }
  }
}
