package com.donts.backend.blog.interfaces.http;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.blog.application.BlogPublicOrigin;
import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.blog.application.dto.PublicBlogSite;
import com.donts.backend.blog.application.render.BlogSyndication;
import com.donts.backend.common.dto.PageResult;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class BlogPageParametersTest {
  @Test
  void invalidPagesUseFirstPageAndSitemapBadParameterIs404() throws Exception {
    var service = mock(PublicBlogService.class);
    when(service.publicSite("site"))
        .thenReturn(PublicBlogSite.builder().siteKey("site").name("Name").links(List.of()).build());
    when(service.publicPosts("site", "", "", false, 1, 20))
        .thenReturn(new PageResult<>(List.of(), 0, 1, 20));
    when(service.publicPosts("site", "", "tag", false, 1, 20))
        .thenReturn(new PageResult<>(List.of(), 1, 1, 20));
    when(service.publicPosts("site", "", "", false, 10000, 20))
        .thenReturn(new PageResult<>(List.of(), 1, 10000, 20));
    var article =
        new com.donts.backend.blog.application.dto.PublicBlogPost(
            com.donts.backend.blog.application.dto.PublicBlogPostSummary.builder()
                .slug("post")
                .build(),
            "<p>content</p>",
            List.of(),
            List.of(),
            1);
    when(service.publicPost("site", "post")).thenReturn(article);
    var controller =
        new BlogHtmlController(
            service,
            mock(BlogSyndication.class),
            new BlogAssets(),
            "https://app.example",
            new BlogPublicOrigin("https://blog.example"));
    var mvc = MockMvcBuilders.standaloneSetup(controller).build();
    for (String page : List.of("abc", "0", "-1", "1.5")) {
      mvc.perform(get("/blog/site/-/posts").param("page", page))
          .andExpect(status().isOk())
          .andExpect(view().name("blog/page"));
    }
    mvc.perform(get("/blog/site/-/tags/tag").param("page", "-1")).andExpect(status().isOk());
    verify(service).publicPosts("site", "", "tag", false, 1, 20);
    mvc.perform(get("/blog/site/-/posts").param("page", "10001")).andExpect(status().isNotFound());
    verify(service).publicPosts("site", "", "", false, 10000, 20);
    verify(service, times(4)).publicPosts("site", "", "", false, 1, 20);
    mvc.perform(get("/blog/site/-/sitemap.xml").param("page", "abc"))
        .andExpect(status().isNotFound());
    mvc.perform(get("/blog/site/-/sitemap.xml").param("page", "01"))
        .andExpect(status().isNotFound());
    mvc.perform(get("/blog")).andExpect(status().isNotFound()).andExpect(view().name("blog/error"));
    mvc.perform(get("/blog/"))
        .andExpect(status().isNotFound())
        .andExpect(view().name("blog/error"));
    mvc.perform(get("/blog/site/-/posts/").param("page", "abc")).andExpect(status().isOk());
    mvc.perform(get("/blog/site/post/"))
        .andExpect(status().isOk())
        .andExpect(model().attribute("article", article));
    mvc.perform(get("/blog/site/-/tags/tag/").param("page", "abc")).andExpect(status().isOk());
    mvc.perform(get("/blog-preview/"))
        .andExpect(status().isOk())
        .andExpect(view().name("blog/preview"));
  }
}
