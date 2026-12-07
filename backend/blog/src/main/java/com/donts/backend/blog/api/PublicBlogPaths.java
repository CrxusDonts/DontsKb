package com.donts.backend.blog.api;

/**
 * 公开博客路由与匿名接口前缀契约。
 */
public final class PublicBlogPaths {
  /**
   * 公开博客文章页面路由前缀。
   */
  public static final String PUBLIC_BLOG_PATH_PREFIX = "/blog/";

  /**
   * 公开博客只读接口与媒体访问前缀。
   */
  public static final String PUBLIC_BLOG_API_PREFIX = "/api/v1/public/blog/";

  /**
   * 匿名单篇私密分享上游回源前缀（兼容旧版 Caddy `/api/*` 反代与边缘 Worker 路径改写）。
   */
  public static final String PUBLIC_SHARE_API_PREFIX = "/api/v1/public/shares/";

  private PublicBlogPaths() {}
}
