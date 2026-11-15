package com.donts.backend.blog.interfaces.http;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.blog.application.PublicBlogService;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class BlogSearchResultsHttpTest {
  private final PublicBlogService service = mock(PublicBlogService.class);
  private final org.springframework.test.web.servlet.MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new BlogSearchResultsController(service))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void normalizesQueryAndPageAndReturnsRawPage() throws Exception {
    when(service.publicSearch("site", "term", 10000, 20))
        .thenReturn(new PageResult<>(List.of(), 0, 10000, 20));
    mvc.perform(get("/blog/site/-/search/results.json").param("q", " term ").param("page", "99999"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.items").isArray())
        .andExpect(jsonPath("$.page").value(10000))
        .andExpect(jsonPath("$.total").value(0))
        .andExpect(jsonPath("$.code").doesNotExist());
  }

  @Test
  void emptySearchStillChecksPublicSite() throws Exception {
    when(service.publicSearch("site", "", 1, 20)).thenReturn(new PageResult<>(List.of(), 0, 1, 20));
    mvc.perform(get("/blog/site/-/search/results.json").param("page", "-1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.page").value(1));
    verify(service).publicSearch("site", "", 1, 20);
  }

  @Test
  void searchFailureIsSafeJsonAndUnavailable() throws Exception {
    when(service.publicSearch("site", "term", 1, 20))
        .thenThrow(new IllegalStateException("secret"));
    mvc.perform(get("/blog/site/-/search/results.json").param("q", "term"))
        .andExpect(status().isServiceUnavailable())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(content().string(containsString("暂时无法搜索")))
        .andExpect(content().string(org.hamcrest.Matchers.not(containsString("secret"))));
  }
}
