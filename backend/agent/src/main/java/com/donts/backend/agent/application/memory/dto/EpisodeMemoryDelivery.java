package com.donts.backend.agent.application.memory.dto;

import java.util.UUID;

/**
 * 任务当前目标修订的交付出处。
 *
 * @param deliveryId 交付标识
 * @param kind 交付种类
 * @param label 交付名称
 * @param status 交付状态
 */
public record EpisodeMemoryDelivery(UUID deliveryId, String kind, String label, String status) {}
