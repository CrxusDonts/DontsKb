package com.donts.backend.knowledge.interfaces.http.navigationstate.dto;

/**
 * 收藏确认，不包含正文修订变化。
 *
 * @param documentId 目标文档
 * @param favorite   已确认的收藏状态
 */
public record FavoriteReceipt(String documentId, boolean favorite) {}
