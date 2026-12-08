package com.donts.backend.capture.api.dto;

import lombok.Builder;

/**
 * 将收集卡片沉淀为知识库正式页面的公开命令。
 *
 * @param clientOperationId 可选幂等操作 UUID
 * @param title             可选目标页面标题；为空时自动采用卡片展示标题
 * @param parentId          可选目标父页面标识
 * @param position          可选目标同级位置（从 0 开始）
 */
@Builder
public record PromoteCaptureCommand(
    String clientOperationId, String title, String parentId, Integer position) {}
