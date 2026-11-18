package com.donts.backend.agent.application.task.dto;

import lombok.Builder;

/**
 * 对话里可见的工作流步骤和目标。
 *
 * @param type 工作流类型
 * @param step 服务端最近进入的步骤
 * @param captureId 所选卡片
 * @param captureRevision 冻结的卡片修订
 * @param documentId 所选文章
 * @param baseRevision 冻结的文章修订
 * @param blockId 目标图块
 */
@Builder(toBuilder = true)
public record DocumentWorkflowView(
    String type,
    String step,
    String captureId,
    Long captureRevision,
    String documentId,
    Long baseRevision,
    String blockId) {}
