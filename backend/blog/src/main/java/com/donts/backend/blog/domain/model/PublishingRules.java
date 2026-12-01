package com.donts.backend.blog.domain.model;

import com.donts.backend.blog.api.PublicBlogPaths;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.model.ContentLinkRules;
import java.nio.charset.StandardCharsets;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 发布输入的明确业务预算，不读取外部资源或原文。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class PublishingRules {
  /**
   * 公开博客文章页面路由前缀。
   */
  public static final String PUBLIC_BLOG_PATH_PREFIX = PublicBlogPaths.PUBLIC_BLOG_PATH_PREFIX;

  /**
   * 公开博客只读接口与媒体访问前缀。
   */
  public static final String PUBLIC_BLOG_API_PREFIX = PublicBlogPaths.PUBLIC_BLOG_API_PREFIX;

  /** 原生发布预览与公开快照共用的正文 HTML UTF-8 字节预算。 */
  public static final int MAX_EMBEDDED_PROJECTION_BYTES = 8 * 1024 * 1024;

  public static String text(String value, int max, boolean empty) {
    if (value == null
        || value.length() > max
        || (!empty && value.isBlank())
        || value.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value;
  }

  public static String slug(String value) {
    if (value == null || value.length() > 100 || !value.matches("[a-z0-9]++(?:-[a-z0-9]++)*+")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value;
  }

  public static String uuid(String value) {
    if (value == null
        || !value.matches(
            "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value;
  }

  public static String httpUrl(String value) {
    if (!ContentLinkRules.isSafeHref(value)
        || !(value.startsWith("https://") || value.startsWith("http://"))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value;
  }

  public static void page(int page, int size) {
    if (page < 1 || page > 1_000_000 || size < 1 || size > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
