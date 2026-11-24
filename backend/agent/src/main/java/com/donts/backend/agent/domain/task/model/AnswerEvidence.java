package com.donts.backend.agent.domain.task.model;

/**
 * 面向用户的回答交付证据。
 *
 * @param deliveryId 对应的交付项标识，可为空表示匹配当前目标默认答复项
 * @param text 候选或最终答复正文
 * @param citationsValid 正文中的材料引用是否全部通过阅读证据校验
 */
public record AnswerEvidence(String deliveryId, String text, boolean citationsValid)
    implements DeliveryEvidence {}
