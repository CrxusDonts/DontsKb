package com.donts.backend.knowledge.api.dto;

/**
 * 文档收藏状态变更回执。
 *
 * @param documentId 文档标识
 * @param favorite   变更后的收藏状态
 */
public record FavoriteStateView(String documentId, boolean favorite) {}
