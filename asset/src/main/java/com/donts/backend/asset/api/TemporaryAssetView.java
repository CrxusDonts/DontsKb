package com.donts.backend.asset.api;

import java.time.Instant;

/**
 * 临时字节回执，不是可供文章绑定的asset。
 * @param id 临时标识
 * @param state stored或expired
 * @param size 字节数
 * @param sha256 摘要
 * @param expiresAt 固定过期时刻
 */
public record TemporaryAssetView(
    String id, String state, long size, String sha256, Instant expiresAt) {}
