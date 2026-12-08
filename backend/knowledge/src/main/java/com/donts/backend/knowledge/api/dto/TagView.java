package com.donts.backend.knowledge.api.dto;

import java.time.Instant;

/**
 * 知识库个人标签公开视图。
 *
 * @param id        标签标识
 * @param name      规范化标签名称
 * @param createdAt 服务端创建时刻
 */
public record TagView(String id, String name, Instant createdAt) {}
