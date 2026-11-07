package com.donts.backend.publishing.interfaces.http.dto;

import com.donts.backend.publishing.domain.model.PublicationSnapshot;

/**
 * 可检查预览及仅管理账号可读取的媒体HTML。
 *
 * @param preview 独立快照/公开清单/告警与到期时间
 * @param html 使用私有预览媒体路由的HTML
 */
public record PreviewView(PublicationSnapshot preview, String html) {}
