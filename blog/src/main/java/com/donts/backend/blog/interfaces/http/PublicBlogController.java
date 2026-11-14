package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.PublicationMedia;
import com.donts.backend.blog.application.dto.PublicBlogPost;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.render.BlogSyndication;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.blog.domain.repository.PublishingRepository.TagCount;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(PublishingRules.PUBLIC_BLOG_API_PREFIX + "{siteKey}")
@RequiredArgsConstructor
public class PublicBlogController {
  /** RSS 订阅响应媒体类型。 */
  private static final String RSS_MEDIA_TYPE = "application/rss+xml";

  /** 只读公开用例，所有内容以当前发布指针授权。 */
  private final PublicBlogService service;

  private final PublicationMedia media;

  /** 安全DOM生成的feed和sitemap，不解析外部XML。 */
  private final BlogSyndication syndication;

  static void writeMedia(PublicMedia media, HttpServletResponse response) throws IOException {
    byte[] bytes = media.bytes();
    boolean inline =
        !media.binding().download()
            && EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(media.binding().mimeType());
    String type = inline ? media.binding().mimeType() : MediaType.APPLICATION_OCTET_STREAM_VALUE;
    response.setContentType(type);
    response.setContentLengthLong(bytes.length);
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
    ContentDisposition.Builder disposition =
        inline ? ContentDisposition.inline() : ContentDisposition.attachment();
    ContentDisposition contentDisposition =
        disposition.filename(media.binding().filename(), StandardCharsets.UTF_8).build();
    response.setHeader(HttpHeaders.CONTENT_DISPOSITION, contentDisposition.toString());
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

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }

  @GetMapping("/site")
  public ApiResponse<PublicBlogSite> site(@PathVariable String siteKey) {
    PublicBlogSite site = service.publicSite(siteKey);
    return ApiResponse.success(site);
  }

  @GetMapping("/posts")
  public ApiResponse<PageResult<PublicBlogPostSummary>> posts(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "") String tag,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    PageResult<PublicBlogPostSummary> posts =
        service.publicPosts(siteKey, "", tag, false, page, pageSize);
    return ApiResponse.success(posts);
  }

  @GetMapping("/posts/{slug}")
  public ApiResponse<PublicBlogPost> post(@PathVariable String siteKey, @PathVariable String slug) {
    PublicBlogPost post = service.publicPost(siteKey, slug);
    return ApiResponse.success(post);
  }

  @GetMapping("/tags")
  public ApiResponse<PageResult<TagCount>> tags(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "50") int pageSize) {
    PageResult<TagCount> tags = service.publicTags(siteKey, page, pageSize);
    return ApiResponse.success(tags);
  }

  @GetMapping("/archive")
  public ApiResponse<PageResult<PublicBlogPostSummary>> archive(
      @PathVariable String siteKey,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    PageResult<PublicBlogPostSummary> posts =
        service.publicPosts(siteKey, "", "", true, page, pageSize);
    return ApiResponse.success(posts);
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
      PageResult<PublicBlogPostSummary> posts = new PageResult<>(List.of(), 0, page, pageSize);
      return ApiResponse.success(posts);
    }
    PageResult<PublicBlogPostSummary> posts =
        service.publicPosts(siteKey, q.trim(), "", true, page, pageSize);
    return ApiResponse.success(posts);
  }

  @GetMapping("/feed")
  public ApiResponse<PageResult<PublicBlogPostSummary>> feed(@PathVariable String siteKey) {
    PageResult<PublicBlogPostSummary> posts = service.publicPosts(siteKey, "", "", true, 1, 50);
    return ApiResponse.success(posts);
  }

  @GetMapping("/feed.xml")
  public void feedXml(
      @PathVariable String siteKey, HttpServletRequest request, HttpServletResponse response)
      throws IOException {
    String feed = syndication.feed(siteKey, origin(request));
    xml(feed, RSS_MEDIA_TYPE, response);
  }

  @GetMapping("/sitemap.xml")
  public void sitemap(
      @PathVariable String siteKey, HttpServletRequest request, HttpServletResponse response)
      throws IOException {
    String sitemap = syndication.sitemapIndex(siteKey, origin(request));
    xml(sitemap, MediaType.APPLICATION_XML_VALUE, response);
  }

  @GetMapping("/sitemap/{page}.xml")
  public void sitemapPage(
      @PathVariable String siteKey,
      @PathVariable int page,
      HttpServletRequest request,
      HttpServletResponse response)
      throws IOException {
    String sitemap = syndication.sitemapPage(siteKey, origin(request), page);
    xml(sitemap, MediaType.APPLICATION_XML_VALUE, response);
  }

  @GetMapping("/media/{versionId}/{key}")
  public void media(
      @PathVariable String siteKey,
      @PathVariable String versionId,
      @PathVariable String key,
      HttpServletResponse response)
      throws IOException {
    PublicMedia media = this.media.publicMedia(siteKey, versionId, key);
    writeMedia(media, response);
  }
}
