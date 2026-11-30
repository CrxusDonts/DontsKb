package com.donts.backend.agent.infrastructure.persistence.memory;

/**
 * 待复核候选只保存来源关联和分组指纹。
 *
 * @param taskId 第一次观察的任务标识
 * @param assertionHash 候选方向指纹
 */
public record PendingPreference(String taskId, String assertionHash) {}
