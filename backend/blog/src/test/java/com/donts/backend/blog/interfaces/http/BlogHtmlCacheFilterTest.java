package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.cache.port.BlogPageCache;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletResponse;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.redisson.client.RedisException;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class BlogHtmlCacheFilterTest {
  private final PublicBlogService service = mock(PublicBlogService.class);
  private final BlogPageCache cache = mock(BlogPageCache.class);
  private final Map<String, String> pages = new HashMap<>();
  private final AtomicInteger renders = new AtomicInteger();
  private final AtomicReference<String> generation = new AtomicReference<>("first");
  private BlogHtmlCacheFilter filter;

  @BeforeEach
  void setup() {
    when(cache.generation()).thenAnswer(call -> generation.get());
    doAnswer(
            call -> {
              generation.set(java.util.UUID.randomUUID().toString());
              pages.clear();
              return null;
            })
        .when(cache)
        .invalidate();
    when(cache.get(anyString()))
        .thenAnswer(call -> Optional.ofNullable(pages.get(call.getArgument(0))));
    doAnswer(
            call -> {
              pages.put(call.getArgument(0), call.getArgument(1));
              return null;
            })
        .when(cache)
        .put(anyString(), anyString());
    filter = new BlogHtmlCacheFilter(cache);
  }

  @Test
  void hitReturnsCompleteUtf8HtmlWithoutExecutingThePageAgain() throws Exception {
    FilterChain readFromDatabase =
        (req, res) -> {
          service.publicSite("site");
          render(req, res);
        };
    var cold = request("/blog/site/post", readFromDatabase);
    verify(service).publicSite("site");
    clearInvocations(service);
    var hot = request("/blog/site/post", readFromDatabase);
    assertThat(cold.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("MISS");
    assertThat(hot.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("HIT");
    assertThat(hot.getContentAsString()).isEqualTo(cold.getContentAsString()).contains("已存正文");
    assertThat(hot.getHeader("Cache-Control")).isEqualTo("no-store");
    assertThat(hot.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
    assertThat(hot.getContentType()).startsWith("text/html");
    assertThat(renders.get()).isEqualTo(1);
    verifyNoInteractions(service);
  }

  @Test
  void invalidationCannotReadTheOldPage() throws Exception {
    request("/blog/site/post", this::render);
    request("/blog/site/post", this::render);
    cache.invalidate();
    var updated = request("/blog/site/post", this::render);
    assertThat(updated.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("MISS");
    assertThat(updated.getContentAsString()).contains("render 2");
    assertThat(renders.get()).isEqualTo(2);
  }

  @Test
  void anOldInFlightRenderCannotRefillTheNewCache() throws Exception {
    request(
        "/blog/site/post",
        (req, res) -> {
          cache.invalidate();
          render(req, res);
        });
    var updated = request("/blog/site/post", this::render);
    assertThat(updated.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("MISS");
    assertThat(updated.getContentAsString()).contains("render 2");
    var hot = request("/blog/site/post", this::render);
    assertThat(hot.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("HIT");
    assertThat(hot.getContentAsString()).contains("render 2");
  }

  @Test
  void withdrawalNeverServesAWarmedPage() throws Exception {
    request("/blog/site/post", this::render);
    cache.invalidate();
    var response =
        request(
            "/blog/site/post",
            (req, res) -> {
              res.setContentType("text/html;charset=UTF-8");
              ((HttpServletResponse) res).setStatus(404);
              res.getWriter().write("页面不存在");
            });
    assertThat(response.getStatus()).isEqualTo(404);
    assertThat(response.getContentAsString()).isEqualTo("页面不存在");
    assertThat(response.getContentAsString()).doesNotContain("已存正文");
  }

  @Test
  void previewSearchFeedsAssetsApisAndHeadBypassThePublicCache() throws Exception {
    for (String path :
        new String[] {
          "/blog-preview",
          "/blog-preview/",
          "/api/v1/public/blog/site/posts",
          "/blog-assets/assets/blog.js",
          "/blog/site/-/search",
          "/blog/site/-/rss.xml",
          "/blog/site/-/sitemap.xml",
          "/robots.txt"
        }) {
      request(path, this::render);
    }
    var head = new MockHttpServletRequest("HEAD", "/blog/site/post");
    head.setServletPath("/blog/site/post");
    filter.doFilter(head, new MockHttpServletResponse(), this::render);
    verifyNoInteractions(service, cache);
  }

  @Test
  void credentialBearingRequestsNeverReadOrWriteThePageCache() throws Exception {
    for (String header : new String[] {"Authorization", "Cookie"}) {
      var request = new MockHttpServletRequest("GET", "/blog/site/post");
      request.setServletPath("/blog/site/post");
      request.addHeader(header, "test-credential");
      var response = new MockHttpServletResponse();
      filter.doFilter(request, response, this::render);
      assertThat(response.getContentAsString()).contains("已存正文");
    }
    verifyNoInteractions(service, cache);
  }

  @Test
  void missingSharedVersionBypassesCacheWithoutRefilling() throws Exception {
    when(cache.generation()).thenThrow(new RedisException("unavailable"));
    var page = request("/blog/site/post", this::render);
    assertThat(page.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("BYPASS");
    assertThat(page.getContentAsString()).contains("已存正文");
    verify(cache, never()).get(anyString());
    verify(cache, never()).put(anyString(), anyString());
  }

  @Test
  void redisReadAndWriteFailuresStillReturnTheNormalPage() throws Exception {
    when(cache.get(anyString())).thenThrow(new RedisException("unavailable"));
    var readFailure = request("/blog/site/post", this::render);
    assertThat(readFailure.getStatus()).isEqualTo(200);
    assertThat(readFailure.getContentAsString()).contains("已存正文");
    doReturn(Optional.empty()).when(cache).get(anyString());
    doThrow(new RedisException("unavailable")).when(cache).put(anyString(), anyString());
    var writeFailure = request("/blog/site/post", this::render);
    assertThat(writeFailure.getStatus()).isEqualTo(200);
    assertThat(writeFailure.getContentAsString()).contains("已存正文");
    assertThat(renders.get()).isEqualTo(2);
  }

  @Test
  void errorsAndOversizedHtmlAreReturnedWithoutCacheInsertion() throws Exception {
    var error =
        request(
            "/blog/site/post",
            (req, res) -> {
              ((HttpServletResponse) res).setStatus(503);
              res.setContentType("text/html;charset=UTF-8");
              res.getWriter().write("暂时不可用");
            });
    assertThat(error.getStatus()).isEqualTo(503);
    var large = "中".repeat(400_000);
    var response =
        request(
            "/blog/site/post",
            (req, res) -> {
              res.setContentType("text/html;charset=UTF-8");
              res.getWriter().write(large);
            });
    assertThat(response.getContentAsString()).isEqualTo(large);
    verify(cache, never()).put(anyString(), anyString());
  }

  @Test
  void paginationAndSitePathsAreSeparateAndAmbiguousParametersBypass() throws Exception {
    var first = new MockHttpServletRequest("GET", "/blog/site/-/posts");
    first.setServletPath("/blog/site/-/posts");
    first.addParameter("page", "1");
    filter.doFilter(first, new MockHttpServletResponse(), this::render);
    var second = new MockHttpServletRequest("GET", "/blog/site/-/posts/");
    second.setServletPath("/blog/site/-/posts/");
    second.addParameter("page", "2");
    filter.doFilter(second, new MockHttpServletResponse(), this::render);
    assertThat(pages).hasSize(2);
    var hot = new MockHttpServletResponse();
    filter.doFilter(second, hot, this::render);
    assertThat(hot.getHeader("X-DontsKb-Blog-Cache")).isEqualTo("HIT");
    var ambiguous = new MockHttpServletRequest("GET", "/blog/site/-/posts");
    ambiguous.setServletPath("/blog/site/-/posts");
    ambiguous.addParameter("page", "2", "1");
    var response = new MockHttpServletResponse();
    filter.doFilter(ambiguous, response, this::render);
    assertThat(response.getHeader("X-DontsKb-Blog-Cache")).isNotEqualTo("HIT");
    assertThat(renders.get()).isEqualTo(3);
  }

  private MockHttpServletResponse request(String path, FilterChain chain) throws Exception {
    var request = new MockHttpServletRequest("GET", path);
    request.setServletPath(path);
    var response = new MockHttpServletResponse();
    filter.doFilter(request, response, chain);
    return response;
  }

  private void render(
      jakarta.servlet.ServletRequest request, jakarta.servlet.ServletResponse response)
      throws java.io.IOException {
    response.setContentType("text/html;charset=UTF-8");
    response
        .getWriter()
        .write(
            "<!doctype html><html><h1>已存正文 render " + renders.incrementAndGet() + "</h1></html>");
  }
}
