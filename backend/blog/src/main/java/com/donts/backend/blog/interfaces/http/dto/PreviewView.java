package com.donts.backend.blog.interfaces.http.dto;

import com.donts.backend.blog.domain.model.PublicationSnapshot;

/**
 * 发布预览及引用私有预览媒体的 HTML；媒体仅供所属账号读取。
 *
 * @param preview 独立快照/公开清单/告警与到期时间
 * @param html    使用私有预览媒体路由的HTML
 */
public record PreviewView(PublicationSnapshot preview, String html) {}
