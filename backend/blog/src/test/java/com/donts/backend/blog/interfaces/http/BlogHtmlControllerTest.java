package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.blog.application.BlogPublicOrigin;
import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogPost;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.application.render.BlogSyndication;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.ui.ExtendedModelMap;

class BlogHtmlControllerTest {
  @Test
  void articleUsesPublishedProjectionAndNoStore() {
    var service = mock(PublicBlogService.class);
    var site =
        PublicBlogSite.builder()
            .siteKey("site")
            .name("Name")
            .tagline("tag")
            .links(List.of())
            .build();
    var summary =
        PublicBlogPostSummary.builder()
            .slug("post")
            .title("Title")
            .summary("Summary")
            .tags(List.of())
            .publishedAt(Instant.EPOCH)
            .updatedAt(Instant.EPOCH)
            .build();
    when(service.publicSite("site")).thenReturn(site);
    when(service.publicPost("site", "post"))
        .thenReturn(new PublicBlogPost(summary, "<p>stored</p>", List.of(), List.of(), 1));
    var controller =
        new BlogHtmlController(
            service,
            mock(BlogSyndication.class),
            new BlogAssets(),
            "http://localhost:5173",
            new BlogPublicOrigin("https://public.example"));
    var model = new ExtendedModelMap();
    var response = new MockHttpServletResponse();
    assertThat(controller.article("site", "post", model, new MockHttpServletRequest(), response))
        .isEqualTo("blog/page");
    assertThat(model.get("article")).isEqualTo(service.publicPost("site", "post"));
    assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
  }
}
