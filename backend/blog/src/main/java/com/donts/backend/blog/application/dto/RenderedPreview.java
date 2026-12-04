package com.donts.backend.blog.application.dto;

import com.donts.backend.blog.domain.model.PublicationSnapshot;

/**
 * 预览快照及使用私有预览媒体路由直接渲染的 HTML，供管理端接口零字符串替换输出。
 *
 * @param preview 已持久化保存的预览快照（其投影仍保留公开媒体前缀供发布复用）
 * @param html    使用私有预览媒体路由渲染的预览正文 HTML
 */
public record RenderedPreview(PublicationSnapshot preview, String html) {}
