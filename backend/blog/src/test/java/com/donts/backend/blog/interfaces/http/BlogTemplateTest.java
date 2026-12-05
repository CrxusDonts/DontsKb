package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.blog.application.dto.*;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.context.support.GenericApplicationContext;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.spring6.templateresolver.SpringResourceTemplateResolver;

class BlogTemplateTest {
  @Test
  void articleEscapesMetadataAndInsertsStoredProjection() {
    var app = new GenericApplicationContext();
    app.registerBean("blogAssets", BlogAssets.class);
    app.refresh();
    var resolver = new SpringResourceTemplateResolver();
    resolver.setApplicationContext(app);
    resolver.setPrefix("classpath:/templates/");
    resolver.setSuffix(".html");
    var engine = new SpringTemplateEngine();
    engine.setTemplateResolver(resolver);
    var context = new Context();
    var site =
        PublicBlogSite.builder()
            .siteKey("site")
            .name("Name")
            .tagline("Tag")
            .links(List.of())
            .build();
    var summary =
        PublicBlogPostSummary.builder()
            .slug("post")
            .title("<unsafe>")
            .summary("summary")
            .tags(List.of())
            .publishedAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .readingMinutes(1)
            .build();
    context.setVariable("blogAssets", new BlogAssets());
    context.setVariable("site", site);
    context.setVariable("siteKey", "site");
    context.setVariable("sitePath", "/blog/site");
    context.setVariable("kind", "article");
    context.setVariable("origin", "https://example.org");
    context.setVariable("year", 2026);
    context.setVariable(
        "article", new PublicBlogPost(summary, "<p>stored body</p>", List.of(), List.of(), 1));
    String html = engine.process("blog/page", context);
    assertThat(html)
        .contains(
            "&lt;unsafe&gt;",
            "<p>stored body</p>",
            "https://example.org/blog/site/post",
            "data-cfasync=\"false\"",
            "/blog-assets/assets/blog.js")
        .doesNotContain("<unsafe>");
    context.setVariable(
        "page", new com.donts.backend.common.dto.PageResult<>(List.of(summary), 21, 1, 20));
    context.removeVariable("article");
    for (String kind : List.of("home", "posts", "archive", "tag", "about", "search")) {
      context.setVariable("kind", kind);
      if (kind.equals("about") || kind.equals("search")) context.removeVariable("page");
      else
        context.setVariable(
            "page", new com.donts.backend.common.dto.PageResult<>(List.of(summary), 21, 1, 20));
      context.setVariable("tag", "tag");
      context.setVariable("tagName", "Tag");
      context.setVariable("years", java.util.Map.of("1970", List.of(summary)));
      String rendered = engine.process("blog/page", context);
      assertThat(rendered).contains("<main", "</html>");
    }
    context.setVariable("kind", "tags");
    context.setVariable("page", new com.donts.backend.common.dto.PageResult<>(List.of(), 0, 1, 50));
    assertThat(engine.process("blog/page", context)).contains("Tags");
    context.setVariable("status", 404);
    context.setVariable("home", "/blog/site");
    assertThat(engine.process("blog/error", context)).contains("页面不存在", "返回站点", "/blog/site");
    context.setVariable("origins", "[\"https://app.example\"]");
    assertThat(engine.process("blog/preview", context))
        .contains("data-app-origins=", "noindex,nofollow", "data-cfasync=\"false\"");
  }
}
