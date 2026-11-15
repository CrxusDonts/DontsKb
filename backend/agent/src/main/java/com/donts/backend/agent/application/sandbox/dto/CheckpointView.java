package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import lombok.Builder;

/**
 * @param id                产品检查点
 * @param ownerId           可信归属
 * @param taskId            来源任务
 * @param sandboxRunId      来源产品运行
 * @param agentRunId        来源租约运行
 * @param goalRevision      冻结目标修订
 * @param fencing           保存时隔离令牌
 * @param templateId        固定模板
 * @param operationId       稳定保存操作
 * @param temporaryObjectId 独立临时对象引用
 * @param sha256            完整tar摘要
 * @param contentFingerprint 规范化路径及文件字节摘要，旧记录可为空
 * @param size              tar字节数
 * @param state             preparing/saved/expired
 * @param createdAt         预留时刻
 * @param expiresAt         默认七天
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CheckpointView(
    String id,
    String ownerId,
    String taskId,
    String sandboxRunId,
    String agentRunId,
    long goalRevision,
    long fencing,
    String templateId,
    String operationId,
    String temporaryObjectId,
    String sha256,
    String contentFingerprint,
    long size,
    String state,
    Instant createdAt,
    Instant expiresAt) {}
