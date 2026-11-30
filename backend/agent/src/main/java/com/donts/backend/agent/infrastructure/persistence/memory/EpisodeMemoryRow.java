package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.EpisodeMemoryDelivery;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import lombok.Builder;

/**
 * 数据库返回的有界任务检索投影。
 *
 * @param taskId 来源任务
 * @param conversationId 来源会话
 * @param conversationTitle 来源会话标题
 * @param status 来源任务状态
 * @param goal 任务目标摘要
 * @param answerExcerpt 回答摘录
 * @param deliveriesJson 交付摘要的 JSON 数组
 * @param endedAt 来源任务末次状态记录时间
 */
@Builder
record EpisodeMemoryRow(
    String taskId,
    String conversationId,
    String conversationTitle,
    String status,
    String goal,
    String answerExcerpt,
    String deliveriesJson,
    Instant endedAt) {
  EpisodeMemoryHit hit() {
    List<EpisodeMemoryDelivery> deliveries =
        List.of(JsonUtils.fromJson(deliveriesJson, EpisodeMemoryDelivery[].class));
    return EpisodeMemoryHit.builder()
        .taskId(UUID.fromString(taskId))
        .conversationId(UUID.fromString(conversationId))
        .conversationTitle(conversationTitle)
        .status(status)
        .goal(goal)
        .answerExcerpt(answerExcerpt)
        .deliveries(deliveries)
        .endedAt(endedAt)
        .build();
  }
}
