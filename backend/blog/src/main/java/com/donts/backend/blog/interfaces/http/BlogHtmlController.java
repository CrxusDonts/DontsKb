package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.application.render.BlogSyndication;
import com.donts.backend.blog.domain.repository.PublishingRepository.TagCount;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.common.json.JsonUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.time.Year;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.TypeMismatchException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;

@Controller
public class BlogHtmlController {
  private static final String PAGE = "page";
  private static final String ARCHIVE = "archive";
  private static final String STATUS = "status";
  private static final String ERROR_VIEW = "blog/error";
  private static final String HOME = "home";
  private final PublicBlogService service;
  private final BlogSyndication syndication;
  private final String origins;
  private final BlogAssets assets;
  private final String publicOrigin;

  public BlogHtmlController(
      PublicBlogService service,
      BlogSyndication syndication,
      BlogAssets assets,
      @Value("${BACKEND_BLOG_APP_ORIGINS:${backend.identity.app-origin:http://localhost:5173}}")
          String origins,
      @Value("${BACKEND_BLOG_PUBLIC_ORIGIN:${backend.identity.app-origin:http://localhost:5173}}")
          String publicOrigin) {
    this.service = service;
    this.syndication = syndication;
    this.assets = assets;
    validateOrigin(publicOrigin);
    if (!(publicOrigin.startsWith("https://") || publicOrigin.startsWith("http://")))
      throw new IllegalArgumentException("Invalid public origin");
    this.publicOrigin = publicOrigin;
    this.origins =
        JsonUtils.toJson(
            Arrays.stream(origins.split("[\\s,]+"))
                .filter(s -> !s.isBlank())
                .peek(BlogHtmlController::validateOrigin)
                .distinct()
                .toList());
    if (this.origins.equals("[]")) throw new IllegalArgumentException("APP_ORIGINS is empty");
  }

  private static void validateOrigin(String value) {
    if (List.of("tauri://localhost", "http://tauri.localhost", "https://tauri.localhost")
        .contains(value)) return;
    URI uri = URI.create(value);
    if (!("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
        || uri.getHost() == null
        || uri.getUserInfo() != null
        || uri.getHost().contains("*")
        || uri.getPort() > 65535
        || !uri.getHost().equals(uri.getHost().toLowerCase(Locale.ROOT))
        || (uri.getPort() == 80 && "http".equals(uri.getScheme()))
        || (uri.getPort() == 443 && "https".equals(uri.getScheme()))
        || uri.getRawQuery() != null
        || uri.getRawFragment() != null
        || (uri.getRawPath() != null && !uri.getRawPath().isEmpty())
        || !value.equals(uri.getScheme() + "://" + uri.getRawAuthority()))
      throw new IllegalArgumentException("Invalid preview origin");
  }

  private String base(
      String key,
      String kind,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
    PublicBlogSite site = service.publicSite(key);
    model.addAttribute("blogAssets", assets);
    model.addAttribute("site", site);
    model.addAttribute("siteKey", key);
    model.addAttribute("sitePath", "/blog/" + key);
    model.addAttribute("kind", kind);
    model.addAttribute("origin", publicOrigin);
    model.addAttribute("year", Year.now().getValue());
    return "blog/page";
  }

  @GetMapping({"/blog/{siteKey}", "/blog/{siteKey}/"})
  public String home(
      @PathVariable String siteKey,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    String view = base(siteKey, HOME, model, request, response);
    model.addAttribute(PAGE, service.publicPosts(siteKey, "", "", false, 1, 6));
    return view;
  }

  @GetMapping({"/blog/{siteKey}/{slug}", "/blog/{siteKey}/{slug}/"})
  public String article(
      @PathVariable String siteKey,
      @PathVariable String slug,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    String view = base(siteKey, "article", model, request, response);
    model.addAttribute("article", service.publicPost(siteKey, slug));
    return view;
  }

  @GetMapping({
    "/blog/{siteKey}/-/{kind:posts|archive|tags|about|search}",
    "/blog/{siteKey}/-/{kind:posts|archive|tags|about|search}/"
  })
  public String listing(
      @PathVariable String siteKey,
      @PathVariable String kind,
      @RequestParam(defaultValue = "1") String page,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    String view = base(siteKey, kind, model, request, response);
    int pageNumber = BlogPageNumber.parse(page);
    if (kind.equals("tags")) {
      PageResult<TagCount> result = service.publicTags(siteKey, pageNumber, 50);
      requirePage(result);
      model.addAttribute(PAGE, result);
    }
    if (kind.equals("posts") || kind.equals(ARCHIVE)) {
      PageResult<PublicBlogPostSummary> result =
          service.publicPosts(siteKey, "", "", kind.equals(ARCHIVE), pageNumber, 20);
      requirePage(result);
      model.addAttribute(PAGE, result);
      if (kind.equals(ARCHIVE)) {
        Map<String, List<PublicBlogPostSummary>> years = new LinkedHashMap<>();
        for (PublicBlogPostSummary post : result.items()) {
          years
              .computeIfAbsent(
                  post.publishedAt().toString().substring(0, 4), ignored -> new ArrayList<>())
              .add(post);
        }
        model.addAttribute("years", years);
      }
    }
    return view;
  }

  @GetMapping({"/blog/{siteKey}/-/tags/{tag}", "/blog/{siteKey}/-/tags/{tag}/"})
  public String tag(
      @PathVariable String siteKey,
      @PathVariable String tag,
      @RequestParam(defaultValue = "1") String page,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    String view = base(siteKey, "tag", model, request, response);
    PageResult<PublicBlogPostSummary> result =
        service.publicPosts(siteKey, "", tag, false, BlogPageNumber.parse(page), 20);
    requirePage(result);
    if (result.total() == 0) throw new BusinessException(ErrorCode.NOT_FOUND);
    String tagName =
        result.items().stream()
            .flatMap(post -> post.tags().stream())
            .filter(t -> t.slug().equals(tag))
            .map(t -> t.name())
            .findFirst()
            .orElse(tag);
    model.addAttribute("tag", tag);
    model.addAttribute("tagName", tagName);
    model.addAttribute(PAGE, result);
    return view;
  }

  private static void requirePage(PageResult<?> result) {
    if (result.page() > 1 && (long) (result.page() - 1) * result.pageSize() >= result.total()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @GetMapping({"/blog", "/blog/", "/blog/{siteKey}/**"})
  public String missing(Model model, HttpServletRequest request, HttpServletResponse response) {
    response.setStatus(404);
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    model.addAttribute(STATUS, 404);
    model.addAttribute(HOME, errorHome(request));
    return ERROR_VIEW;
  }

  @GetMapping({"/blog-preview", "/blog-preview/"})
  public String preview(Model model, HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
    model.addAttribute("blogAssets", assets);
    response.setHeader(
        "Content-Security-Policy",
        "frame-src 'none'; frame-ancestors "
            + String.join(" ", JsonUtils.fromJson(origins, String[].class)));
    model.addAttribute("origins", origins);
    model.addAttribute("year", Year.now().getValue());
    return "blog/preview";
  }

  @GetMapping(value = "/blog/{siteKey}/-/rss.xml", produces = "application/rss+xml")
  @ResponseBody
  public String rss(
      @PathVariable String siteKey, HttpServletRequest request, HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    return syndication.feed(siteKey, publicOrigin);
  }

  @GetMapping(value = "/blog/{siteKey}/-/sitemap.xml", produces = "application/xml")
  @ResponseBody
  public String sitemap(
      @PathVariable String siteKey,
      @RequestParam(required = false) String page,
      HttpServletRequest request,
      HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    if (page == null) return syndication.publicSitemapIndex(siteKey, publicOrigin);
    if (!page.matches("[1-9][0-9]*")) throw new BusinessException(ErrorCode.NOT_FOUND);
    try {
      return syndication.sitemapPage(siteKey, publicOrigin, Integer.parseInt(page));
    } catch (NumberFormatException ex) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @GetMapping(value = "/robots.txt", produces = "text/plain")
  @ResponseBody
  public String robots() {
    return "User-agent: *\nDisallow: /blog-preview\n";
  }

  @ExceptionHandler(BusinessException.class)
  public String failure(
      BusinessException failure,
      Model model,
      HttpServletRequest request,
      HttpServletResponse response) {
    int status = failure.getCode() == ErrorCode.NOT_FOUND ? 404 : failure.getCode().getStatus();
    response.setStatus(status);
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    model.addAttribute(STATUS, status);
    model.addAttribute(HOME, errorHome(request));
    return ERROR_VIEW;
  }

  @ExceptionHandler(Exception.class)
  public String unavailable(
      Exception failure, Model model, HttpServletRequest request, HttpServletResponse response) {
    int status =
        failure instanceof ErrorResponse error
            ? error.getStatusCode().value()
            : failure instanceof TypeMismatchException ? 400 : 503;
    response.setStatus(status);
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    model.addAttribute(STATUS, status);
    model.addAttribute(HOME, errorHome(request));
    return ERROR_VIEW;
  }

  private static String errorHome(HttpServletRequest request) {
    String[] parts = request.getRequestURI().split("/");
    if (parts.length >= 3
        && parts[1].equals("blog")
        && parts[2].matches("[a-z0-9]+(?:-[a-z0-9]+)*")
        && parts[2].length() <= 100) return "/blog/" + parts[2];
    return "/";
  }
}
