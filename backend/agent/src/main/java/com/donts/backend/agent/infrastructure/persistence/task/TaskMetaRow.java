package com.donts.backend.agent.infrastructure.persistence.task;

import lombok.Builder;

/**
 * 仅查询 {@code agent_tasks} 单表的轻量任务元数据投影，供心跳续租、执行轨迹落库与活动进展热路径使用，
 * 避免触发 20 表关联的完整 {@code TASK_SELECT} 投影。
 *
 * @param id 任务唯一标识
 * @param conversationId 所属会话标识
 * @param ownerId 任务归属账号标识
 * @param goalRevision 当前目标修订号
 * @param status 当前任务状态编码
 * @param currentAction 当前执行阶段动作，可为空
 */
@Builder(toBuilder = true)
public record TaskMetaRow(
    String id,
    String conversationId,
    String ownerId,
    long goalRevision,
    String status,
    String currentAction) {}
