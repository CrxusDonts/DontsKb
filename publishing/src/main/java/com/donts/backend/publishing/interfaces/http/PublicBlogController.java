package com.donts.backend.publishing.interfaces.http;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.publishing.application.PublishingService;
import com.donts.backend.publishing.application.dto.PublicBlogPost;
import com.donts.backend.publishing.application.dto.PublicBlogPostSummary;
import com.donts.backend.publishing.application.dto.PublicBlogSite;
import com.donts.backend.publishing.application.dto.PublicMedia;
import com.donts.backend.publishing.application.render.BlogSyndication;
import com.donts.backend.publishing.domain.model.PublishingRules;
import com.donts.backend.publishing.domain.repository.PublishingRepository.TagCount;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/public/blog/{siteKey}")
@RequiredArgsConstructor
public class PublicBlogController {
  /**
   * 只读公开用例，所有内容以当前发布指针授权。
   */
  private final PublishingService service;

  /**
   * 安全DOM生成的feed和sitemap，不解析外部XML。
   */
  private final BlogSyndication syndication;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
  }

  @GetMapping("/site")
  public ApiResponse<PublicBlogSite> site(@PathVariable String siteKey) {
    return ApiResponse.success(service.publicSite(siteKey));
  }

  @GetMapping("/posts")
  public ApiResponse<PageResult<PublicBlogPostSummary>> posts(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "") String tag,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(service.publicPosts(siteKey, "", tag, false, page, pageSize));
  }

  @GetMapping("/posts/{slug}")
  public ApiResponse<PublicBlogPost> post(@PathVariable String siteKey, @PathVariable String slug) {
    return ApiResponse.success(service.publicPost(siteKey, slug));
  }

  @GetMapping("/tags")
  public ApiResponse<PageResult<TagCount>> tags(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "50") int pageSize) {
    return ApiResponse.success(service.publicTags(siteKey, page, pageSize));
  }

  @GetMapping("/archive")
  public ApiResponse<PageResult<PublicBlogPostSummary>> archive(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(service.publicPosts(siteKey, "", "", true, page, pageSize));
  }

  @GetMapping("/search")
  public ApiResponse<PageResult<PublicBlogPostSummary>> search(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    if (q.isBlank()) {
      PublishingRules.page(page, pageSize);
      service.publicSite(siteKey);
      return ApiResponse.success(new PageResult<>(List.of(), 0, page, pageSize));
    }
    return ApiResponse.success(service.publicPosts(siteKey, q.trim(), "", true, page, pageSize));
  }

  @GetMapping("/feed")
  public ApiResponse<PageResult<PublicBlogPostSummary>> feed(@PathVariable String siteKey) {
    return ApiResponse.success(service.publicPosts(siteKey, "", "", true, 1, 50));
  }

  @GetMapping("/feed.xml")
  public void feedXml(
      @PathVariable String siteKey, HttpServletRequest request, HttpServletResponse response)
      throws IOException {
    xml(syndication.feed(siteKey, origin(request)), "application/rss+xml", response);
  }

  @GetMapping("/sitemap.xml")
  public void sitemap(
      @PathVariable String siteKey, HttpServletRequest request, HttpServletResponse response)
      throws IOException {
    xml(syndication.sitemapIndex(siteKey, origin(request)), "application/xml", response);
  }

  @GetMapping("/sitemap/{page}.xml")
  public void sitemapPage(
      @PathVariable String siteKey,
      @PathVariable int page,
      HttpServletRequest request,
      HttpServletResponse response)
      throws IOException {
    xml(syndication.sitemapPage(siteKey, origin(request), page), "application/xml", response);
  }

  @GetMapping("/media/{versionId}/{key}")
  public void media(
      @PathVariable String siteKey,
      @PathVariable String versionId,
      @PathVariable String key,
      HttpServletResponse response)
      throws IOException {
    writeMedia(service.publicMedia(siteKey, versionId, key), response);
  }

  static void writeMedia(PublicMedia media, HttpServletResponse response) throws IOException {
    byte[] bytes = media.bytes();
    boolean inline =
        !media.binding().download()
            && PublishingRules.IMAGE_TYPES.contains(media.binding().mimeType());
    String type = inline ? media.binding().mimeType() : MediaType.APPLICATION_OCTET_STREAM_VALUE;
    response.setContentType(type);
    response.setContentLengthLong(bytes.length);
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    ContentDisposition.Builder disposition =
        inline ? ContentDisposition.inline() : ContentDisposition.attachment();
    response.setHeader(
        "Content-Disposition",
        disposition
            .filename(media.binding().filename(), StandardCharsets.UTF_8)
            .build()
            .toString());
    response.getOutputStream().write(bytes);
  }

  private static void xml(String xml, String type, HttpServletResponse response)
      throws IOException {
    response.setContentType(type);
    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
    response.getWriter().write(xml);
  }

  private static String origin(HttpServletRequest request) {
    String authority = request.getServerName();
    if (request.getServerPort() != 80 && request.getServerPort() != 443) {
      authority += ":" + request.getServerPort();
    }
    return request.getScheme() + "://" + authority;
  }
}
