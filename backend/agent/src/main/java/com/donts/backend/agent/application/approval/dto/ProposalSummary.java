package com.donts.backend.agent.application.approval.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 用户审批提案的公开摘要。
 *
 * @param id 审批提案稳定标识
 * @param taskId 所属任务标识
 * @param kind 业务类型的稳定字符串编码
 * @param targetId 目标资源标识；新建页面为创建操作 UUID，收集创建为 new-inbox 占位目标
 * @param baseRevision 目标资源的基准修订号，用于并发检查
 * @param goalRevision 目标修订号，防止旧目标结果覆盖新目标
 * @param summary 可供用户审阅的提案摘要
 * @param digest 批准时必须匹配的提案内容摘要
 * @param status 当前处理状态的稳定字符串编码
 * @param expiresAt 授权或提案失效时刻，对外采用 ISO 8601 UTC 字符串
 * @param receipt 权威操作回执，尚未执行成功时为 null
 * @param deliveryId 可选绑定的交付项标识，未绑定时为 null
 * @param autoApproved 是否在 Bypass 模式下由服务端自动批准执行
 * @param updatedAt 提案最近状态更新时间，可为空
 */
@Builder(toBuilder = true)
public record ProposalSummary(
    String id,
    String taskId,
    String kind,
    String targetId,
    long baseRevision,
    long goalRevision,
    String summary,
    String digest,
    String status,
    Instant expiresAt,
    OperationReceipt receipt,
    String deliveryId,
    boolean autoApproved,
    Instant updatedAt) {}
