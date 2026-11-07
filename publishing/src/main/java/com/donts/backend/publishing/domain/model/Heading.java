package com.donts.backend.publishing.domain.model;

/**
 * 公开文章目录项。
 * @param anchor 页内锚点
 * @param title 标题文字
 * @param level 标题层级
 */
public record Heading(String anchor, String title, int level) {}
