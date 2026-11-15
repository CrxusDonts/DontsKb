package com.donts.backend.blog.application.dto;

/**
 * 公开资源下载信息。
 *
 * @param filename 文件名
 * @param mimeType 媒体类型
 * @param size     字节数
 * @param url      清单授权的公开路径
 */
public record PublicBlogDownload(String filename, String mimeType, long size, String url) {}
