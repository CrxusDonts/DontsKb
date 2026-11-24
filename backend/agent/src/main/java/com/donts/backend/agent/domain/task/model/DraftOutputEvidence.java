package com.donts.backend.agent.domain.task.model;

/**
 * 尚未正式发布的工作区草稿证据，只能作为草稿展示，不能满足正式产物交付。
 *
 * @param deliveryId 绑定的交付项标识，可为空
 * @param ref 草稿产物的引用，尚未落盘对象时可为空
 * @param reason 仍停留在草稿态的原因说明
 */
public record DraftOutputEvidence(String deliveryId, OutputRef ref, String reason)
    implements DeliveryEvidence {}
