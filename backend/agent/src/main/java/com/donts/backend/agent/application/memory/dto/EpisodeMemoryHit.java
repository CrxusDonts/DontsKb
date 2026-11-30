package com.donts.backend.agent.application.memory.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lombok.Builder;

/**
 * 带出处的跨会话任务摘要。
 *
 * @param taskId 来源任务
 * @param conversationId 来源会话
 * @param conversationTitle 来源会话标题
 * @param status 来源任务状态
 * @param goal 来源任务目标摘要
 * @param answerExcerpt 围绕命中词项的回答摘录，可为空
 * @param deliveries 来源目标修订的交付摘要
 * @param endedAt 来源任务末次状态记录时间
 */
@Builder
public record EpisodeMemoryHit(
    UUID taskId,
    UUID conversationId,
    String conversationTitle,
    String status,
    String goal,
    String answerExcerpt,
    List<EpisodeMemoryDelivery> deliveries,
    Instant endedAt) {}
