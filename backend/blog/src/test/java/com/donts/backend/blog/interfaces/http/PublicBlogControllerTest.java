package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.donts.backend.blog.application.BlogPublicOrigin;
import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.PublicationMedia;
import com.donts.backend.blog.application.dto.PublicBlogPostSummary;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.application.render.BlogSyndication;
import com.donts.backend.common.dto.PageResult;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PublicBlogControllerTest {
  @Test
  void rssAndSitemapIgnoreMaliciousHostHeadersAndUseConfiguredPublicOrigin() throws Exception {
    PublicBlogService service = mock(PublicBlogService.class);
    PublicBlogSite site =
        PublicBlogSite.builder()
            .siteKey("notes")
            .name("Notes")
            .tagline("Tagline")
            .links(List.of())
            .build();
    PublicBlogPostSummary summary =
        PublicBlogPostSummary.builder()
            .slug("hello-world")
            .title("Hello")
            .summary("Summary")
            .tags(List.of())
            .publishedAt(Instant.parse("2026-12-09T00:00:00Z"))
            .updatedAt(Instant.parse("2026-12-09T00:00:00Z"))
            .build();
    when(service.publicSite("notes")).thenReturn(site);
    when(service.publicPosts("notes", "", "", true, 1, 50))
        .thenReturn(new PageResult<>(List.of(summary), 1, 1, 50));
    when(service.publicPosts("notes", "", "", true, 1, 1))
        .thenReturn(new PageResult<>(List.of(summary), 1, 1, 1));
    when(service.publicPosts("notes", "", "", true, 1, 100))
        .thenReturn(new PageResult<>(List.of(summary), 1, 1, 100));

    PublicBlogController controller =
        new PublicBlogController(
            service,
            mock(PublicationMedia.class),
            new BlogSyndication(service),
            new BlogPublicOrigin("https://blog.example.com"));
    MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

    String feedXml =
        mvc.perform(
                get("/api/v1/public/blog/notes/feed.xml")
                    .header("Host", "evil.attacker.test:8443")
                    .header("X-Forwarded-Host", "evil-forwarded.test")
                    .with(
                        req -> {
                          req.setScheme("http");
                          req.setServerName("evil.attacker.test");
                          req.setServerPort(8443);
                          return req;
                        }))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(feedXml)
        .contains("https://blog.example.com/blog/notes")
        .contains("https://blog.example.com/blog/notes/hello-world")
        .doesNotContain("evil.attacker.test")
        .doesNotContain("evil-forwarded.test");

    String sitemapIndex =
        mvc.perform(
                get("/api/v1/public/blog/notes/sitemap.xml")
                    .header("Host", "evil.attacker.test")
                    .with(
                        req -> {
                          req.setServerName("evil.attacker.test");
                          return req;
                        }))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(sitemapIndex)
        .contains("https://blog.example.com/api/v1/public/blog/notes/sitemap/1.xml")
        .doesNotContain("evil.attacker.test");

    String sitemapPage =
        mvc.perform(
                get("/api/v1/public/blog/notes/sitemap/1.xml")
                    .header("Host", "evil.attacker.test")
                    .with(
                        req -> {
                          req.setServerName("evil.attacker.test");
                          return req;
                        }))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(sitemapPage)
        .contains("https://blog.example.com/blog/notes/hello-world")
        .doesNotContain("evil.attacker.test");
  }

  @Test
  void rejectsMalformedOrUnsafePublicOrigins() {
    for (String bad :
        List.of(
            "",
            "   ",
            "https://blog.example.com/",
            "https://blog.example.com/path",
            "https://BLOG.example.com",
            "https://blog.example.com:443",
            "http://blog.example.com:80",
            "https://user@blog.example.com",
            "https://*.example.com",
            "tauri://localhost",
            "javascript:alert(1)")) {
      assertThatThrownBy(() -> new BlogPublicOrigin(bad))
          .isInstanceOf(IllegalArgumentException.class);
    }
  }
}
