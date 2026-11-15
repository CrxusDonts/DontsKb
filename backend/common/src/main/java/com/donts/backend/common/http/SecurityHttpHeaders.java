package com.donts.backend.common.http;

import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 跨业务 HTTP 安全响应头常量，保持 common 模块不依赖 Web 框架。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SecurityHttpHeaders {
  /**
   * 禁止中间节点或浏览器缓存私有响应内容的 Cache-Control 指令值。
   */
  public static final String CACHE_CONTROL_NO_STORE = "no-store";

  /**
   * 禁用浏览器 MIME 类型嗅探的响应头名称。
   */
  public static final String X_CONTENT_TYPE_OPTIONS = "X-Content-Type-Options";

  /**
   * X-Content-Type-Options 响应头的禁用嗅探指令值。
   */
  public static final String NOSNIFF = "nosniff";
}
