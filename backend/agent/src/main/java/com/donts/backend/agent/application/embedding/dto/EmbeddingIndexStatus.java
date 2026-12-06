package com.donts.backend.agent.application.embedding.dto;

import lombok.Builder;

/**
 * 账号级语义检索后台向量索引进度与健康摘要。
 *
 * @param state 状态编码（{@code disabled} / {@code indexing} / {@code ready} / {@code provider_unavailable} / {@code error}）
 * @param indexedMemories 已按当前指纹向量化的个人记忆数
 * @param totalMemories 当前有效个人记忆总数
 * @param indexedEpisodes 已按当前指纹向量化的历史任务数
 * @param totalEpisodes 纳入检索范围的历史任务总数
 * @param activeDimensions 当前索引实际向量维度（尚未产出向量时为空）
 * @param lastErrorCode 最近一次后台失败的安全错误码（无错误时为空）
 */
@Builder
public record EmbeddingIndexStatus(
    String state,
    int indexedMemories,
    int totalMemories,
    int indexedEpisodes,
    int totalEpisodes,
    Integer activeDimensions,
    String lastErrorCode) {}
