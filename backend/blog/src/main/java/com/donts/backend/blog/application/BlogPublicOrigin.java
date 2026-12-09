package com.donts.backend.blog.application;

import java.net.URI;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** 博客公开来源与预览父页面来源的统一配置与严格校验组件，彻底避免拼接不可信请求头。 */
@Component
public class BlogPublicOrigin {
  /** 允许嵌入预览页的桌面端来源白名单。 */
  private static final List<String> TAURI_ORIGINS =
      List.of("tauri://localhost", "http://tauri.localhost", "https://tauri.localhost");

  /** 已通过严格规范化校验的公开博客与分享链接来源（不含尾斜杠）。 */
  private final String publicOrigin;

  public BlogPublicOrigin(
      @Value("${BACKEND_BLOG_PUBLIC_ORIGIN:${backend.identity.app-origin:http://localhost:5173}}")
          String publicOrigin) {
    this.publicOrigin = validatePublicOrigin(publicOrigin);
  }

  public String publicOrigin() {
    return publicOrigin;
  }

  /** 校验博客公开来源：仅允许规范化的 http/https 源（不含路径、查询、片段、通配符、用户信息或默认端口）。 */
  public static String validatePublicOrigin(String value) {
    validateOrigin(value, false);
    return value;
  }

  /** 解析并校验预览允许的父页面来源列表（支持 Tauri 桌面来源），去重并保序。 */
  public static List<String> parsePreviewOrigins(String rawOrigins) {
    if (rawOrigins == null) {
      throw new IllegalArgumentException("APP_ORIGINS is empty");
    }
    List<String> parsed =
        Arrays.stream(rawOrigins.split("[\\s,]+"))
            .filter(s -> !s.isBlank())
            .peek(origin -> validateOrigin(origin, true))
            .distinct()
            .toList();
    if (parsed.isEmpty()) {
      throw new IllegalArgumentException("APP_ORIGINS is empty");
    }
    return parsed;
  }

  private static void validateOrigin(String value, boolean allowTauri) {
    String message = allowTauri ? "Invalid preview origin" : "Invalid public origin";
    if (value == null || value.isBlank()) {
      throw new IllegalArgumentException(message);
    }
    if (allowTauri && TAURI_ORIGINS.contains(value)) {
      return;
    }
    URI uri = URI.create(value);
    if (!hasValidSchemeAndHost(uri) || !hasCanonicalAuthorityOnly(uri, value)) {
      throw new IllegalArgumentException(message);
    }
  }

  private static boolean hasValidSchemeAndHost(URI uri) {
    String scheme = uri.getScheme();
    String host = uri.getHost();
    if (!("http".equals(scheme) || "https".equals(scheme)) || host == null) {
      return false;
    }
    if (uri.getUserInfo() != null || host.contains("*")) {
      return false;
    }
    return host.equals(host.toLowerCase(Locale.ROOT)) && isNonDefaultPort(scheme, uri.getPort());
  }

  private static boolean isNonDefaultPort(String scheme, int port) {
    if (port > 65535) {
      return false;
    }
    return !(port == 80 && "http".equals(scheme)) && !(port == 443 && "https".equals(scheme));
  }

  private static boolean hasCanonicalAuthorityOnly(URI uri, String rawValue) {
    boolean hasPath = uri.getRawPath() != null && !uri.getRawPath().isEmpty();
    return uri.getRawQuery() == null
        && uri.getRawFragment() == null
        && !hasPath
        && rawValue.equals(uri.getScheme() + "://" + uri.getRawAuthority());
  }
}
