package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.application.cache.port.BlogPageCache;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

/** 公开页面先读缓存；未命中走现有 MVC，写操作提交后统一失效。 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 10)
@RequiredArgsConstructor
public class BlogHtmlCacheFilter extends OncePerRequestFilter {
  private static final String CACHE_HEADER = "X-DontsKb-Blog-Cache";
  private static final int MAX_BYTES = 1024 * 1024;
  private static final Set<String> LISTINGS = Set.of("posts", "archive", "tags");
  private final BlogPageCache cache;

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    Route route = route(request);
    if (route == null) {
      chain.doFilter(request, response);
      return;
    }
    String key;
    Optional<String> saved;
    try {
      key = route.site() + ":" + cache.generation() + ":" + route.path();
      saved = cache.get(key);
    } catch (RuntimeException unavailable) {
      // A cache miss or unavailable Redis uses the ordinary database-backed MVC path.
      response.setHeader(CACHE_HEADER, "BYPASS");
      chain.doFilter(request, response);
      return;
    }
    if (saved.isPresent()) {
      response.setCharacterEncoding(StandardCharsets.UTF_8.name());
      response.setContentType("text/html");
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader(CACHE_HEADER, "HIT");
      response.getWriter().write(saved.get());
      return;
    }
    response.setHeader(CACHE_HEADER, "MISS");
    ContentCachingResponseWrapper captured = new ContentCachingResponseWrapper(response);
    try {
      chain.doFilter(request, captured);
      if (captured.getStatus() == 200
          && captured.getContentType() != null
          && captured.getContentType().startsWith("text/html")
          && StandardCharsets.UTF_8.name().equalsIgnoreCase(captured.getCharacterEncoding())
          && captured.getHeader("Set-Cookie") == null
          && captured.getContentSize() > 0
          && captured.getContentSize() <= MAX_BYTES) {
        try {
          String html = new String(captured.getContentAsByteArray(), StandardCharsets.UTF_8);
          cache.put(key, html);
        } catch (RuntimeException unavailable) {
          response.setHeader(CACHE_HEADER, "BYPASS");
        }
      }
    } finally {
      captured.copyBodyToResponse();
    }
  }

  private static Route route(HttpServletRequest request) {
    if (!request.getMethod().equals("GET")
        || request.getHeader("Authorization") != null
        || request.getHeader("Cookie") != null) return null;
    String path = request.getServletPath();
    if (path.endsWith("/")) path = path.substring(0, path.length() - 1);
    String[] parts = path.split("/", -1);
    if (parts.length < 3 || !parts[1].equals("blog") || !slug(parts[2])) return null;
    String site = parts[2];
    if (parts.length == 3) return new Route(site, path);
    if (parts.length == 4 && slug(parts[3])) return new Route(site, path);
    return listingRoute(request, site, path, parts);
  }

  private static Route listingRoute(
      HttpServletRequest request, String site, String path, String[] parts) {
    if (parts.length == 5 && parts[3].equals("-") && parts[4].equals("about"))
      return new Route(site, path);
    boolean listing = parts.length == 5 && parts[3].equals("-") && LISTINGS.contains(parts[4]);
    boolean tag =
        parts.length == 6 && parts[3].equals("-") && parts[4].equals("tags") && slug(parts[5]);
    if (!listing && !tag) return null;
    String[] pages = request.getParameterValues("page");
    if (pages != null && pages.length != 1) return null;
    int page = pages == null ? 1 : BlogPageNumber.parse(pages[0]);
    return new Route(site, path + "?page=" + page);
  }

  private static boolean slug(String value) {
    return value.length() <= 100 && value.matches("[a-z0-9]+(?:-[a-z0-9]+)*");
  }

  private record Route(String site, String path) {}
}
