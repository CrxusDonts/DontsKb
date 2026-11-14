package com.donts.backend.agent.application.tavily.dto;

import lombok.Builder;

/**
 * 本人任务目标修订下唯一的异步研究凭据索引，不包含原始密钥。
 *
 * @param id                产品侧研究身份
 * @param ownerId           可信账号
 * @param taskId            原始任务
 * @param goalRevision      原始目标修订
 * @param inputHash         不可变供应商输入指纹
 * @param credentialVersion 密钥版本的不可逆摘要
 * @param state             权威提交状态
 * @param requestId         已确认的供应商请求ID
 * @param reason            安全失败原因
 */
@Builder(toBuilder = true)
public record TavilyResearchJob(
    String id,
    String ownerId,
    String taskId,
    long goalRevision,
    String inputHash,
    String credentialVersion,
    TavilyResearchState state,
    String requestId,
    String reason) {}
