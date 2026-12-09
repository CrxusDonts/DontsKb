package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.blog.application.BlogPublicOrigin;
import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.render.BlogSyndication;
import com.donts.backend.common.dto.PageResult;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.ui.ExtendedModelMap;

class BlogPublicRoutesTest {
  @Test
  void sitemapIndexLinksToPublicPageAndPreviewIsNoStoreWithRestrictedAncestors() {
    var service = mock(PublicBlogService.class);
    when(service.publicPosts("site", "", "", true, 1, 1))
        .thenReturn(new PageResult<PublicBlogPostSummary>(List.of(), 101, 1, 1));
    var syndication = new BlogSyndication(service);
    String index = syndication.publicSitemapIndex("site", "https://example.org");
    assertThat(index)
        .contains("https://example.org/blog/site/-/sitemap.xml?page=1")
        .doesNotContain("/api/v1/");
    var controller =
        new BlogHtmlController(
            service,
            syndication,
            new BlogAssets(),
            "https://app.example",
            new BlogPublicOrigin("https://public.example"));
    var response = new MockHttpServletResponse();
    controller.preview(new ExtendedModelMap(), response);
    var site =
        com.donts.backend.blog.application.dto.PublicBlogSite.builder()
            .siteKey("site")
            .name("Name")
            .tagline("Tag")
            .links(List.of())
            .build();
    when(service.publicSite("site")).thenReturn(site);
    when(service.publicPosts("site", "", "", false, 1, 6))
        .thenReturn(new PageResult<>(List.of(), 0, 1, 6));
    var model = new ExtendedModelMap();
    var request = new MockHttpServletRequest();
    request.setServerName("attacker.example");
    controller.home("site", model, request, new MockHttpServletResponse());
    assertThat(model.get("origin")).isEqualTo("https://public.example");
    assertThatThrownBy(
            () ->
                new BlogHtmlController(
                    service,
                    syndication,
                    new BlogAssets(),
                    "https://app.example; frame-ancestors *",
                    new BlogPublicOrigin("https://public.example")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
    assertThat(response.getHeader("Content-Security-Policy"))
        .contains("frame-ancestors https://app.example", "frame-src 'none'");
  }
}
