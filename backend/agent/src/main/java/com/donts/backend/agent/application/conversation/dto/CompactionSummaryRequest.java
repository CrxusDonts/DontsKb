package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import lombok.Builder;

/**
 * 请求引擎层生成会话级交接摘要的不可变输入。
 *
 * @param ownerId 可信账号标识
 * @param modelVersion 已校验的不可变模型版本标识
 * @param options 绑定模型的执行选项
 * @param sourceTranscript 按时间排序的待压缩对话历史与前序摘要文本
 * @param instruction 可选用户保留重点说明，未指定时为 null
 * @param conversationId 可选所属会话标识（供可观测追踪聚合 Session）
 */
@Builder
public record CompactionSummaryRequest(
    String ownerId,
    String modelVersion,
    ModelExecutionOptions options,
    String sourceTranscript,
    String instruction,
    String conversationId) {}
