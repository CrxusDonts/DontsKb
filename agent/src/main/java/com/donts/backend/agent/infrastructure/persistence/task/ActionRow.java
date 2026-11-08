package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 任务引导、编辑或恢复动作的幂等记录。
 *
 * @param kind         动作类型编码
 * @param baseRevision 动作要求的目标修订
 * @param instruction  引导或编辑内容；恢复动作时为空
 */
public record ActionRow(String kind, long baseRevision, String instruction) {}
