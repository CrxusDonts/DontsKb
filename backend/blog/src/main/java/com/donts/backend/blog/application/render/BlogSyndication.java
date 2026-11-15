package com.donts.backend.blog.application.render;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.TransformerException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;

/** 只从当前公开读模型构造RSS与有界sitemap，不包含原文或私有资源地址。 */
@Component
@RequiredArgsConstructor
public class BlogSyndication {
  /** sitemap的标准地址元素。 */
  private static final String SITEMAP_LOCATION = "loc";

  /** 当前公开版本读取入口，撤回后不会从历史快照回退。 */
  private final PublicBlogService publishing;

  private static void text(Document document, Element parent, String name, String value) {
    Element element = document.createElement(name);
    element.setTextContent(value);
    parent.appendChild(element);
  }

  public String feed(String key, String origin) {
    PublishingRules.httpUrl(origin);
    PublicBlogSite site = publishing.publicSite(key);
    PageResult<PublicBlogPostSummary> page = publishing.publicPosts(key, "", "", true, 1, 50);
    try {
      Document document = BlogRenderer.document();
      Element rss = document.createElement("rss");
      rss.setAttribute("version", "2.0");
      document.appendChild(rss);
      Element channel = document.createElement("channel");
      rss.appendChild(channel);
      text(document, channel, "title", site.name());
      text(document, channel, "link", origin + PublishingRules.PUBLIC_BLOG_PATH_PREFIX + key);
      text(document, channel, "description", site.tagline());
      for (PublicBlogPostSummary post : page.items()) {
        Element item = document.createElement("item");
        channel.appendChild(item);
        String url = origin + PublishingRules.PUBLIC_BLOG_PATH_PREFIX + key + "/" + post.slug();
        text(document, item, "title", post.title());
        text(document, item, "link", url);
        text(document, item, "guid", url);
        text(document, item, "description", post.summary());
        text(
            document,
            item,
            "pubDate",
            DateTimeFormatter.RFC_1123_DATE_TIME.format(post.publishedAt().atZone(ZoneOffset.UTC)));
        for (BlogTag tag : post.tags()) {
          text(document, item, "category", tag.name());
        }
      }
      return BlogRenderer.serialize(document, false);
    } catch (ParserConfigurationException | TransformerException | RuntimeException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  public String sitemapIndex(String key, String origin) {
    return sitemapIndex(key, origin, false);
  }

  public String publicSitemapIndex(String key, String origin) {
    return sitemapIndex(key, origin, true);
  }

  private String sitemapIndex(String key, String origin, boolean publicPath) {
    PublishingRules.httpUrl(origin);
    PageResult<PublicBlogPostSummary> result = publishing.publicPosts(key, "", "", true, 1, 1);
    long pages = Math.max(1, (result.total() + 99) / 100);
    if (pages > 50_000) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    try {
      Document document = BlogRenderer.document();
      Element root = document.createElement("sitemapindex");
      root.setAttribute("xmlns", "http://www.sitemaps.org/schemas/sitemap/0.9");
      document.appendChild(root);
      for (long page = 1; page <= pages; page++) {
        Element sitemap = document.createElement("sitemap");
        root.appendChild(sitemap);
        text(
            document,
            sitemap,
            SITEMAP_LOCATION,
            publicPath
                ? origin
                    + PublishingRules.PUBLIC_BLOG_PATH_PREFIX
                    + key
                    + "/-/sitemap.xml?page="
                    + page
                : origin
                    + PublishingRules.PUBLIC_BLOG_API_PREFIX
                    + key
                    + "/sitemap/"
                    + page
                    + ".xml");
      }
      return BlogRenderer.serialize(document, false);
    } catch (ParserConfigurationException | TransformerException | RuntimeException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  public String sitemapPage(String key, String origin, int page) {
    PublishingRules.httpUrl(origin);
    PageResult<PublicBlogPostSummary> result = publishing.publicPosts(key, "", "", true, page, 100);
    if (page > Math.max(1, (result.total() + 99) / 100)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    try {
      Document document = BlogRenderer.document();
      Element root = document.createElement("urlset");
      root.setAttribute("xmlns", "http://www.sitemaps.org/schemas/sitemap/0.9");
      document.appendChild(root);
      if (page == 1) {
        Element url = document.createElement("url");
        root.appendChild(url);
        text(
            document,
            url,
            SITEMAP_LOCATION,
            origin + PublishingRules.PUBLIC_BLOG_PATH_PREFIX + key);
      }
      for (PublicBlogPostSummary post : result.items()) {
        Element url = document.createElement("url");
        root.appendChild(url);
        text(
            document,
            url,
            SITEMAP_LOCATION,
            origin + PublishingRules.PUBLIC_BLOG_PATH_PREFIX + key + "/" + post.slug());
        text(document, url, "lastmod", post.updatedAt().toString());
      }
      return BlogRenderer.serialize(document, false);
    } catch (ParserConfigurationException | TransformerException | RuntimeException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }
}
