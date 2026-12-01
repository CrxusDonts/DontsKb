package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 任务控制动作的幂等记录。
 *
 * @param kind         动作类型编码
 * @param baseRevision 动作要求的目标修订
 * @param instruction  引导或编辑内容；恢复动作时为空
 * @param targetTaskId 队列补充所指定的目标任务
 * @param targetGoalRevision 队列补充所指定的目标修订
 */
public record ActionRow(
    String kind,
    long baseRevision,
    String instruction,
    String targetTaskId,
    Long targetGoalRevision) {}
