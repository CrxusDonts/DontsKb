package com.donts.backend.agent.domain.task.model;

import java.util.List;

/**
 * 冻结时从持久任务提取的旧轮次摘要，回答正文仍由来源任务保存。
 *
 * @param ref 来源任务的精确目标修订
 * @param goalExcerpt 任务目标的有界原文前缀
 * @param status 冻结时已记录的任务状态
 * @param reason 冻结时已记录的受阻原因，可为空
 * @param deliveredLabels 已核验交付项名称
 */
public record ConversationDigest(
    TaskRef ref, String goalExcerpt, String status, String reason, List<String> deliveredLabels) {
  public ConversationDigest {
    deliveredLabels = List.copyOf(deliveredLabels);
  }
}
