package com.donts.backend.knowledge.infrastructure.persistence.search;

import java.time.Instant;

/**
 * 搜索结果的只读存储投影，不加载正文或向接口暴露数据库对象。
 *
 * @param id        文档标识
 * @param title     文档标题，未命名时为空字符串
 * @param revision  当前修订号，从 1 开始
 * @param updatedAt 最近一次成功保存的 UTC 时刻
 */
public record SearchRow(String id, String title, long revision, Instant updatedAt) {}
